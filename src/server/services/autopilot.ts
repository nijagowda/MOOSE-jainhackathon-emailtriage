import { and, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { autopilotActions, customers, emailAnalyses, emailIdentifiers, emails, incidents, outboxMessages, tickets, type AutopilotPlan, type TicketStatus } from "../db/schema";
import type { EmailRow, Exec, TicketRow } from "../db/types";
import { matchKnowledgeBase } from "../data/knowledge-base";
import { currentAgent, currentRole } from "../tenant";
import { logActivity } from "./activity";
import { T, fmtMoney, replySubject } from "./autopilot-templates";
import { now } from "./clock";
import type { CombinedAnalysis } from "./hybrid";
import { stripQuoted } from "./normalize";
import { issueRefund, lookupOrder, orderAgeDays } from "./orders";
import { amountInUsd } from "./rules";
import { getSettings } from "./settings";
import type { AutopilotMode, Settings } from "./settings-defaults";
import { changeStatus, TICKET_LABEL } from "./tickets";

/**
 * Autopilot: after an email is triaged, deterministic policy code decides what happens next and either does it
 * ("done") or stops and asks a person ("pending" = the Needs-you queue).
 *
 * Safety rules, enforced here in code:
 *  - The AI only classifies. It never chooses an action, a refund amount or a ticket state.
 *  - Autopilot acts alone only when its mode is "auto", confidence is above the threshold and the email
 *    did not try to instruct the AI. Otherwise the same action is prepared and waits for a person.
 *  - Reply texts are fixed templates filled with facts from our own data. Refunds follow a written policy.
 *  - Every action stores its reasons and can be undone.
 */
type Ap = Settings["autopilot"];
export type ActionRow = typeof autopilotActions.$inferSelect;
export type Sender = "autopilot" | "support" | "operations";
const HOUR = 3_600_000;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const DEPT: Record<string, string> = { engineering: "Engineering", finance: "Finance", support: "Customer Support", senior_review: "Senior Review", operations: "Operations" };

export type EmailOutcome =
  | { type: "spam" }
  | { type: "review"; suggestedTicketId: number | null; explanation: string[] }
  | { type: "new" | "merged"; ticket: TicketRow; explanation: string[] };

interface NewAction {
  emailId?: number | null;
  ticketId?: number | null;
  incidentId?: number | null;
  kind: string;
  title: string;
  reasons: string[];
  plan: AutopilotPlan;
  confidence?: number | null;
  auto: boolean;
  dedupeKey?: string;
  by?: Sender;
  nowMs: number;
}

// ---------- executing ----------

function sendReply(db: Exec, t: TicketRow, reply: { subject: string; body: string }, action: { id: number | null; kind: string }, by: Sender, nowMs: number) {
  const c = db.select().from(customers).where(eq(customers.id, t.customerId)).get();
  if (!c) return;
  db.insert(outboxMessages).values({ ticketId: t.id, actionId: action.id, toEmail: c.email, toName: c.name, subject: reply.subject, body: reply.body, kind: action.kind, sentBy: by, sentVia: by === "autopilot" ? null : currentAgent(), createdAt: new Date(nowMs) }).run();
  logActivity(db, { ticketId: t.id, type: "reply_sent", actor: by === "autopilot" ? "system" : "user", message: `Reply sent to ${c.email} ${by === "autopilot" ? "by autopilot" : `by ${by === "operations" ? "Operations" : "Support"}${currentAgent() ? ` via AI agent "${currentAgent()}"` : ""}`} (simulated send).`, at: nowMs });
}

/** Runs a plan. Used for automatic actions and for actions a person approved, so both behave identically. */
export function executePlan(db: Exec, action: { id: number | null; kind: string; ticketId: number | null }, plan: AutopilotPlan, nowMs: number, by: Sender) {
  let t = action.ticketId ? db.select().from(tickets).where(eq(tickets.id, action.ticketId)).get() : undefined;
  if (plan.refund) {
    issueRefund(db, plan.refund.orderId, plan.refund.amount, nowMs);
    if (t) logActivity(db, { ticketId: t.id, type: "refund_issued", actor: by === "autopilot" ? "system" : "user", message: `Refund of ${fmtMoney(plan.refund.amount, plan.refund.currency)} issued for order ${plan.refund.orderId} ${by === "autopilot" ? "by autopilot under the refund policy" : `after approval by a person${currentAgent() ? ` via AI agent "${currentAgent()}"` : ""}`} (mock order system).`, at: nowMs });
  }
  if (!t) return;
  if (plan.reply?.body.trim()) sendReply(db, t, plan.reply, action, by, nowMs);
  if (plan.awaitCustomer) db.update(tickets).set({ awaitingCustomerSince: new Date(nowMs), nudgedAt: null }).where(eq(tickets.id, t.id)).run();
  t = db.select().from(tickets).where(eq(tickets.id, t.id)).get()!;
  const actor = by === "autopilot" ? "system" : "user";
  if (plan.resolve) {
    db.update(tickets).set({ awaitingCustomerSince: null, nudgedAt: null }).where(eq(tickets.id, t.id)).run();
    changeStatus(db, t.id, "resolved", nowMs, actor);
  } else if (plan.setStatus && plan.setStatus !== t.status && t.status !== "resolved" && rank(plan.setStatus) > rank(t.status)) {
    changeStatus(db, t.id, plan.setStatus, nowMs, actor);
  }
}
const rank = (s: TicketStatus) => ["new", "draft_ready", "ticket_created", "resolved"].indexOf(s);

export function recordAction(db: Exec, a: NewAction): ActionRow | null {
  const by = a.by ?? "autopilot";
  const row = db
    .insert(autopilotActions)
    .values({
      emailId: a.emailId ?? null,
      ticketId: a.ticketId ?? null,
      incidentId: a.incidentId ?? null,
      kind: a.kind,
      status: a.auto ? "done" : "pending",
      title: a.title,
      reasons: a.reasons,
      plan: a.plan,
      confidence: a.confidence ?? null,
      dedupeKey: a.dedupeKey ?? null,
      decidedBy: a.auto ? by : null,
      decidedAt: a.auto ? new Date(a.nowMs) : null,
      createdAt: new Date(a.nowMs),
    })
    .onConflictDoNothing({ target: autopilotActions.dedupeKey })
    .returning()
    .get();
  if (!row) return null;
  if (a.auto) executePlan(db, row, a.plan, a.nowMs, by);
  if (a.ticketId) logActivity(db, { ticketId: a.ticketId, emailId: a.emailId ?? null, type: a.auto ? "autopilot_action" : "autopilot_waiting", actor: "system", message: a.auto ? `Autopilot: ${a.title}. ${a.reasons[0] ?? ""}` : `Autopilot stopped and asked a person: ${a.title}. ${a.reasons[0] ?? ""}`, at: a.nowMs });
  return row;
}

/** Decides whether autopilot may act alone for this email, and if not, why. */
function gate(ap: Ap, mode: AutopilotMode, c: Pick<CombinedAnalysis, "confidence" | "injectionSuspected">, confidence = c.confidence) {
  const why: string[] = [];
  if (mode === "suggest") why.push("Autopilot is set to \"suggest only\" for this kind of email.");
  if (c.injectionSuspected) why.push("The email contains instructions aimed at the AI, so a person must decide.");
  else if (confidence < ap.minConfidence) why.push(`Classification confidence is ${pct(confidence)}, below the ${pct(ap.minConfidence)} needed to act alone.`);
  return { off: mode === "off", auto: mode === "auto" && why.length === 0, why };
}

const nameOf = (db: Exec, customerId: number) => db.select().from(customers).where(eq(customers.id, customerId)).get() ?? null;
const hasPending = (db: Exec, ticketId: number) => !!db.select({ id: autopilotActions.id }).from(autopilotActions).where(and(eq(autopilotActions.ticketId, ticketId), eq(autopilotActions.status, "pending"))).get();

// ---------- the policy: what to do after each email ----------

export function autopilotAfterEmail(tx: Exec, email: EmailRow, c: CombinedAnalysis, outcome: EmailOutcome, settings: Settings, nowMs: number) {
  const ap = settings.autopilot;
  if (!ap.enabled) return;

  if (outcome.type === "spam") {
    const g = gate(ap, ap.spam, c);
    if (g.off) return;
    recordAction(tx, {
      emailId: email.id,
      kind: "spam_filtered",
      title: g.auto ? `Filtered spam from ${email.fromEmail}` : `Looks like spam: "${email.subject || "(no subject)"}". Confirm?`,
      reasons: [`Classified as spam (${pct(c.confidence)} confidence): ${c.reasoningTags.slice(0, 3).join(", ") || "bulk or unsolicited mail"}.`, "No ticket and no SLA clock were created.", ...g.why],
      plan: {},
      confidence: c.confidence,
      auto: g.auto,
      nowMs,
    });
    return;
  }

  if (outcome.type === "review") {
    recordAction(tx, {
      emailId: email.id,
      ticketId: outcome.suggestedTicketId,
      kind: "thread_review",
      title: `Same issue or a new one? "${email.subject || "(no subject)"}"`,
      reasons: [...outcome.explanation.slice(0, 3), "The match score is in the uncertain range, so autopilot did not guess."],
      plan: {},
      confidence: c.confidence,
      auto: false,
      nowMs,
    });
    return;
  }

  const t = tx.select().from(tickets).where(eq(tickets.id, outcome.ticket.id)).get();
  if (!t) return;
  const cust = nameOf(tx, t.customerId);
  const name = cust?.name ?? null;
  const label = TICKET_LABEL(t.id);
  const subject = replySubject(t.title, label);

  if (outcome.type === "merged") return afterFollowUp(tx, email, c, t, outcome.explanation, settings, nowMs, name, subject);

  if (t.category === "bug_report") {
    const g = gate(ap, ap.bug, c);
    if (g.off) return;
    if (t.incidentId) {
      // The outage flow already answered this customer (see onIncidentJoined); tie that action to this email.
      const held = tx.select().from(autopilotActions).where(eq(autopilotActions.dedupeKey, `holding:${t.id}:${t.incidentId}`)).get();
      if (held && held.emailId == null) tx.update(autopilotActions).set({ emailId: email.id }).where(eq(autopilotActions.id, held.id)).run();
      if (held) return;
    }
    recordAction(tx, {
      emailId: email.id,
      ticketId: t.id,
      kind: "bug_ack",
      title: g.auto ? `Acknowledged the bug report and sent it to ${DEPT[t.department ?? "engineering"]}` : `Send the acknowledgement for this bug report?`,
      reasons: [`Classified as bug report (${pct(c.confidence)} confidence), priority ${t.effectivePriority}.`, `Routed to ${DEPT[t.department ?? "engineering"]}. SLA: ${t.slaPolicyName}.`, ...g.why],
      plan: { reply: { subject, body: T.bugAck(name, label, c.sentiment === "negative") }, setStatus: "ticket_created" },
      confidence: c.confidence,
      auto: g.auto,
      nowMs,
    });
    if (t.effectivePriority === "critical" && !t.incidentId) {
      recordAction(tx, {
        ticketId: t.id,
        kind: "critical_alert",
        title: `Critical: ${t.title}`,
        reasons: [...c.urgencyExplanation.slice(0, 2), "Critical tickets always get a named person, even when the customer has been answered."],
        plan: { setStatus: "ticket_created" },
        confidence: c.confidence,
        auto: false,
        dedupeKey: `critical:${t.id}`,
        nowMs,
      });
    }
    return;
  }

  if (t.category === "refund_request") return handleRefund(tx, email, c, t, settings, nowMs, name, subject);
  return handleInquiry(tx, email, c, t, settings, nowMs, name, subject);
}

function handleInquiry(tx: Exec, email: EmailRow, c: CombinedAnalysis, t: TicketRow, settings: Settings, nowMs: number, name: string | null, subject: string) {
  const ap = settings.autopilot;
  const label = TICKET_LABEL(t.id);
  const fresh = stripQuoted(email.body);
  const matches = matchKnowledgeBase(email.subject, fresh);
  const blockers: string[] = [];
  if (!matches.length) blockers.push("No help article matches this question.");
  if (c.ids.length) blockers.push(`It mentions ${c.ids.map((i) => i.raw).slice(0, 2).join(", ")}, so it needs an account lookup rather than a general answer.`);
  if (fresh.length > 700) blockers.push("The message is long, so a standard answer may miss part of it.");
  if (t.effectivePriority === "high" || t.effectivePriority === "critical") blockers.push(`Priority is ${t.effectivePriority}.`);

  if (!blockers.length) {
    // A matching help article is itself evidence about what the email is, so it lifts a borderline confidence.
    const confidence = Math.max(c.confidence, 0.8);
    const g = gate(ap, ap.inquiry, c, confidence);
    if (g.off) return;
    const questions = matches.filter((m) => !m.article.feedback).slice(0, 2);
    const feedback = matches.find((m) => m.article.feedback);
    const used = questions.length ? questions.map((m) => m.article) : [feedback!.article];
    const body = questions.length ? T.kbAnswer(name, used.map((a) => a.answer)) : T.feedbackThanks(name, used[0].answer);
    recordAction(tx, {
      emailId: email.id,
      ticketId: t.id,
      kind: "kb_answered",
      title: g.auto ? `Answered from the help article "${used.map((a) => a.title).join('" and "')}" and closed the ticket` : `Send the help-article answer "${used[0].title}"?`,
      reasons: [`The question matches the help article "${used.map((a) => a.title).join('", "')}".`, "The answer text is copied from the article, not written by the AI.", ...g.why],
      plan: { reply: { subject, body }, resolve: true },
      confidence,
      auto: g.auto,
      nowMs,
    });
    return;
  }

  const g = gate(ap, ap.inquiry, c);
  if (g.off) return;
  if (g.auto) {
    recordAction(tx, {
      emailId: email.id,
      ticketId: t.id,
      kind: "inquiry_ack",
      title: "Told the customer their question was received",
      reasons: ["A person will answer; the customer is not left without a reply meanwhile."],
      plan: { reply: { subject, body: T.inquiryAck(name, label) }, setStatus: "ticket_created" },
      confidence: c.confidence,
      auto: true,
      nowMs,
    });
  }
  recordAction(tx, {
    emailId: email.id,
    ticketId: t.id,
    kind: "answer_needed",
    title: `Needs a personal answer: ${t.title}`,
    reasons: [...blockers, ...g.why],
    plan: { reply: { subject, body: "" }, resolve: true },
    confidence: c.confidence,
    auto: false,
    dedupeKey: `answer:${t.id}`,
    nowMs,
  });
}

/** Refund policy. Every branch is a rule a finance lead could read and sign off. */
function handleRefund(tx: Exec, email: EmailRow, c: CombinedAnalysis, t: TicketRow, settings: Settings, nowMs: number, name: string | null, subject: string) {
  const ap = settings.autopilot;
  const g = gate(ap, ap.refund, c);
  if (g.off) return;
  const base = { emailId: email.id, ticketId: t.id, confidence: c.confidence, nowMs };

  // Order numbers and amounts may sit in an earlier email of the same conversation.
  const thread = tx.select({ id: emails.id }).from(emails).where(eq(emails.ticketId, t.id)).all().map((e) => e.id);
  const threadIds = thread.length ? tx.select().from(emailIdentifiers).where(and(inArray(emailIdentifiers.emailId, thread), eq(emailIdentifiers.kind, "order"))).all() : [];
  const orderId = c.ids.find((i) => i.kind === "order") ?? threadIds[0] ?? null;
  let claimed = { amount: c.amount, currency: c.currency };
  if (claimed.amount == null && thread.length) {
    const earlier = tx.select().from(emailAnalyses).where(and(inArray(emailAnalyses.emailId, thread), isNotNull(emailAnalyses.amount))).get();
    if (earlier) claimed = { amount: earlier.amount, currency: earlier.currency };
  }

  if (!orderId) {
    recordAction(tx, {
      ...base,
      kind: "info_requested",
      title: g.auto ? "Asked the customer for their order number" : "Ask the customer for their order number?",
      reasons: ["The email has no order number, so the payment cannot be located.", "The ticket waits for the customer; they get one reminder before it is closed.", ...g.why],
      plan: { reply: { subject, body: T.askOrderId(name) }, setStatus: "ticket_created", awaitCustomer: true },
      auto: g.auto,
      dedupeKey: `askorder:${t.id}`,
    });
    return;
  }

  const order = lookupOrder(tx, orderId, email.fromEmail, claimed, ap.simulateOrders, nowMs);
  if (!order) {
    recordAction(tx, { ...base, kind: "refund_review", title: `Refund request: order ${orderId.raw} was not found`, reasons: [`Order ${orderId.raw} is not in the order system.`, "A person should check the order number with the customer.", ...g.why], plan: { reply: { subject, body: "" } }, auto: false, dedupeKey: `refund:${t.id}` });
    return;
  }
  const facts = [
    { label: "Order", value: `${order.raw}${order.simulated ? " (simulated)" : ""}` },
    { label: "Order total", value: fmtMoney(order.total, order.currency) },
    { label: "Placed", value: `${orderAgeDays(order, nowMs)} days ago` },
  ];

  if (order.customerEmail !== email.fromEmail.toLowerCase()) {
    recordAction(tx, {
      ...base,
      kind: "refund_review",
      title: `Refund blocked: order ${order.raw} belongs to a different customer`,
      reasons: [`Order ${order.raw} was placed with another email address, not ${email.fromEmail}.`, "Autopilot never refunds an order to someone who does not own it. Approving sends a request to verify ownership; no money moves."],
      plan: { reply: { subject, body: T.verifyOwner(name, order.raw) }, setStatus: "ticket_created", awaitCustomer: true, facts },
      auto: false,
      dedupeKey: `refund:${t.id}`,
    });
    return;
  }

  const remaining = Math.round((order.total - order.refundedAmount) * 100) / 100;
  if (remaining <= 0) {
    recordAction(tx, {
      ...base,
      kind: "refund_status",
      title: g.auto ? `Told the customer that order ${order.raw} was already refunded` : `Tell the customer that order ${order.raw} was already refunded?`,
      reasons: [`Order ${order.raw} was already refunded in full (${fmtMoney(order.refundedAmount, order.currency)}).`, "A second refund for the same order is never issued.", ...g.why],
      plan: { reply: { subject, body: T.refundAlready(name, fmtMoney(order.refundedAmount, order.currency), order.raw, (order.refundedAt ?? new Date(nowMs)).toDateString()) }, resolve: true, facts },
      auto: g.auto,
    });
    return;
  }

  const sameCurrency = !claimed.currency || claimed.currency === order.currency;
  const amount = claimed.amount != null && sameCurrency && claimed.amount <= remaining ? claimed.amount : remaining;
  const usd = amountInUsd(amount, order.currency);
  const age = orderAgeDays(order, nowMs);
  const money = fmtMoney(amount, order.currency);
  const fails: string[] = [];
  if (usd > ap.refundAutoLimit) fails.push(`${money} is above the automatic refund limit of ${fmtMoney(ap.refundAutoLimit, "USD")}.`);
  if (age > ap.refundWindowDays) fails.push(`The order is ${age} days old; automatic refunds stop at ${ap.refundWindowDays} days.`);
  const plan: AutopilotPlan = {
    refund: { orderId: order.orderId, amount, currency: order.currency },
    reply: { subject, body: T.refundApproved(name, money, order.raw) },
    declineReply: { subject, body: T.refundDeclined(name, order.raw, age > ap.refundWindowDays ? `the order was placed ${age} days ago, which is outside our ${ap.refundWindowDays}-day refund period.` : "it does not meet our refund policy.") },
    resolve: true,
    facts: [...facts, { label: "Refund amount", value: money }],
  };
  const auto = g.auto && fails.length === 0;
  recordAction(tx, {
    ...base,
    kind: auto ? "refund_approved" : "refund_review",
    title: auto ? `Refunded ${money} for order ${order.raw} and closed the ticket` : `Refund of ${money} for order ${order.raw} needs your approval`,
    reasons: auto
      ? [`The order belongs to this customer, is ${age} days old (limit ${ap.refundWindowDays}) and ${money} is within the automatic limit of ${fmtMoney(ap.refundAutoLimit, "USD")}.`, "Refund issued in the order system and confirmation sent."]
      : [...fails, ...g.why, "The refund and both replies are prepared: approve or decline with one click."],
    plan,
    auto,
    dedupeKey: `refund:${t.id}`,
  });
}

const CONFIRMS = [
  /\b(it'?s|its|it is|that'?s|all|everything|issue|problem|this) (is )?(now |all )?(working|works|fixed|resolved|sorted|solved|good)\b/i,
  /\b(works|working) (now|again|fine|perfectly)\b/i,
  /\b(received|got) (the|my) (refund|money|payment|order|package|parcel)\b/i,
  /\b(you can|please|feel free to) close (this|the|my) (ticket|case|request|issue)\b/i,
  /\bno (further|more) (action|help|assistance) (is )?(needed|required)\b/i,
  /\bnever ?mind\b/i,
  /\bproblem solved\b/i,
];
const NEGATION = /\b(not|still|hasn'?t|haven'?t|isn'?t|doesn'?t|didn'?t|won'?t|can'?t|cannot|unable|yet|but)\b/i;

/** "Thanks, it works now" closes a ticket; "it still doesn't work" must never do so. */
export function isResolutionConfirmation(text: string): boolean {
  const t = stripQuoted(text);
  return t.length <= 400 && CONFIRMS.some((p) => p.test(t)) && !NEGATION.test(t);
}

function afterFollowUp(tx: Exec, email: EmailRow, c: CombinedAnalysis, t: TicketRow, explanation: string[], settings: Settings, nowMs: number, name: string | null, subject: string) {
  const ap = settings.autopilot;
  const label = TICKET_LABEL(t.id);
  if (t.awaitingCustomerSince) tx.update(tickets).set({ awaitingCustomerSince: null, nudgedAt: null }).where(eq(tickets.id, t.id)).run();
  const g = gate(ap, ap.followUp, c);
  if (g.off) return;
  const base = { emailId: email.id, ticketId: t.id, confidence: c.confidence, nowMs };
  const merged = (why: string) =>
    recordAction(tx, { ...base, kind: "followup_merged", title: `Added the follow-up to ${label} instead of opening a new ticket`, reasons: [explanation[0] ?? "Same customer and same issue.", why, "The original SLA deadline was kept."], plan: {}, auto: true });

  if (t.department === "operations" && t.incidentId) return merged("The customer already has the outage status update; Operations sees the new message.");

  if (isResolutionConfirmation(email.body) && c.sentiment !== "negative") {
    // The customer's own words are the evidence here, so a shaky category on a two-line reply does not block it.
    const g = gate(ap, ap.followUp, c, Math.max(c.confidence, 0.8));
    recordAction(tx, {
      ...base,
      kind: "confirmed_resolved",
      title: g.auto ? `Customer confirmed it is sorted: closed ${label}` : `Customer says it is sorted. Close ${label}?`,
      reasons: ["The customer wrote that the problem is solved, with no sign that anything is still wrong.", ...g.why],
      plan: { reply: { subject, body: T.confirmed(name) }, resolve: true },
      auto: g.auto,
    });
    return;
  }

  if (t.category === "refund_request") {
    const refunded = tx
      .select()
      .from(autopilotActions)
      .where(and(eq(autopilotActions.ticketId, t.id), inArray(autopilotActions.status, ["done", "approved"]), inArray(autopilotActions.kind, ["refund_approved", "refund_review"])))
      .all()
      .find((a) => a.plan.refund);
    if (refunded?.plan.refund) {
      const r = refunded.plan.refund;
      recordAction(tx, {
        ...base,
        kind: "refund_status",
        title: g.auto ? `Answered a "where is my refund" follow-up on ${label}` : `Tell the customer their refund was already issued?`,
        reasons: [`A refund of ${fmtMoney(r.amount, r.currency)} was already issued on this ticket.`, "The customer gets the status instead of waiting for a person.", ...g.why],
        plan: { reply: { subject, body: T.refundAlready(name, fmtMoney(r.amount, r.currency), r.orderId, (refunded.decidedAt ?? new Date(nowMs)).toDateString()) }, resolve: true },
        auto: g.auto,
      });
      return;
    }
    // The customer may be answering "what is your order number?": run the refund policy again with the whole thread.
    if (!hasPending(tx, t.id) && ap.refund !== "off") {
      const hasOrder = c.ids.some((i) => i.kind === "order");
      if (hasOrder) return handleRefund(tx, email, c, t, settings, nowMs, name, subject);
    }
  }

  const chasing = t.followUpCount >= settings.escalation.followUpBumpCount || c.sentiment === "negative";
  if (chasing && !hasPending(tx, t.id)) {
    if (g.auto) {
      recordAction(tx, { ...base, kind: "chaser_ack", title: `Told the customer their request ${label} was escalated`, reasons: [`Follow-up #${t.followUpCount}; priority is now ${t.effectivePriority}.`], plan: { reply: { subject, body: T.chaserAck(name, label) } }, auto: true, dedupeKey: `chaserack:${t.id}` });
    }
    recordAction(tx, {
      ...base,
      kind: "chaser",
      title: `Customer is chasing: ${t.title}`,
      reasons: [`${t.followUpCount} follow-up${t.followUpCount === 1 ? "" : "s"} on ${label}${c.sentiment === "negative" ? ", and the tone is frustrated" : ""}.`, `Priority is now ${t.effectivePriority}. The SLA deadline was not reset.`, "A personal reply is needed; autopilot does not send a second standard message."],
      plan: { reply: { subject, body: "" } },
      auto: false,
      dedupeKey: `chaser:${t.id}`,
    });
    return;
  }
  merged(chasing ? "A person has already been asked to reply on this ticket." : "No reply was needed.");
}

// ---------- outages ----------

/** Tickets joined a cross-customer incident: tell each affected customer once that the outage is known. */
export function onIncidentJoined(db: Exec, incidentId: number, title: string, joined: TicketRow[], totalCustomers: number, nowMs: number) {
  const ap = getSettings().autopilot;
  if (!ap.enabled || ap.bug === "off") return;
  for (const t of joined) {
    const cust = nameOf(db, t.customerId);
    const label = TICKET_LABEL(t.id);
    recordAction(db, {
      ticketId: t.id,
      incidentId,
      kind: "outage_holding",
      title: ap.bug === "auto" ? `Told ${cust?.name ?? cust?.email ?? "the customer"} this is a known outage (INC-${incidentId})` : `Send the outage status update to ${cust?.name ?? "the customer"}?`,
      reasons: [`${totalCustomers} different customers reported the same problem, so it is treated as one outage.`, "Each affected customer gets one status update and the ticket goes to Operations."],
      plan: { reply: { subject: replySubject(t.title, label), body: T.holding(cust?.name ?? null, title, totalCustomers) }, setStatus: "ticket_created" },
      auto: ap.bug === "auto",
      dedupeKey: `holding:${t.id}:${incidentId}`,
      nowMs,
    });
  }
}

/** Operations marked the outage fixed: every affected customer is told, then the tickets are closed by the caller. */
export function onIncidentFixed(db: Exec, incidentId: number, title: string, open: TicketRow[], nowMs: number): number {
  const ap = getSettings().autopilot;
  if (!ap.enabled || ap.bug === "off") return 0;
  let sent = 0;
  for (const t of open) {
    const cust = nameOf(db, t.customerId);
    const row = recordAction(db, {
      ticketId: t.id,
      incidentId,
      kind: "outage_fixed",
      title: `Told ${cust?.name ?? cust?.email ?? "the customer"} the outage is fixed (INC-${incidentId})`,
      reasons: ["Operations marked the outage as fixed.", "Every affected customer is told automatically and their ticket is closed."],
      plan: { reply: { subject: replySubject(t.title, TICKET_LABEL(t.id)), body: T.fixed(cust?.name ?? null, title) } },
      auto: true,
      by: "operations",
      dedupeKey: `fixed:${t.id}:${incidentId}:${nowMs}`,
      nowMs,
    });
    if (row) sent++;
  }
  return sent;
}

// ---------- silence: reminders and auto-close ----------

/** Idempotent: one reminder per waiting period, then one close. Safe to run on every read. */
export function autopilotSweep(db: Exec, nowMs: number, settings: Settings): { nudged: number; closed: number } {
  const ap = settings.autopilot;
  const out = { nudged: 0, closed: 0 };
  if (!ap.enabled || ap.followUp !== "auto") return out;
  const waiting = db.select().from(tickets).where(and(isNotNull(tickets.awaitingCustomerSince), ne(tickets.status, "resolved"))).all();
  for (const t of waiting) {
    const since = t.awaitingCustomerSince!.getTime();
    const cust = nameOf(db, t.customerId);
    const label = TICKET_LABEL(t.id);
    const subject = replySubject(t.title, label);
    if (!t.nudgedAt && nowMs - since >= ap.nudgeAfterHours * HOUR) {
      const row = recordAction(db, { ticketId: t.id, kind: "nudge_sent", title: `Reminded the customer on ${label}: still waiting for their reply`, reasons: [`No reply for ${ap.nudgeAfterHours} hours after we asked for details.`], plan: { reply: { subject, body: T.nudge(cust?.name ?? null, label) } }, auto: true, dedupeKey: `nudge:${t.id}:${since}`, nowMs });
      db.update(tickets).set({ nudgedAt: new Date(nowMs) }).where(eq(tickets.id, t.id)).run();
      if (row) out.nudged++;
    } else if (t.nudgedAt && nowMs - t.nudgedAt.getTime() >= ap.closeAfterHours * HOUR) {
      const row = recordAction(db, { ticketId: t.id, kind: "auto_closed", title: `Closed ${label}: the customer did not reply`, reasons: [`No reply for ${ap.closeAfterHours} hours after the reminder.`, "The ticket reopens automatically if the customer writes again."], plan: { reply: { subject, body: T.autoClosed(cust?.name ?? null, label) }, resolve: true }, auto: true, dedupeKey: `close:${t.id}:${since}`, nowMs });
      if (row) out.closed++;
    }
  }
  return out;
}

// ---------- read model ----------

const BUTTONS: Record<string, { approve: string; decline: string | null }> = {
  refund_review: { approve: "Approve refund", decline: "Decline refund" },
  thread_review: { approve: "Same issue: merge", decline: "New ticket" },
  spam_filtered: { approve: "Yes, spam", decline: "Not spam" },
  answer_needed: { approve: "Send and close", decline: "Dismiss" },
  chaser: { approve: "Send reply", decline: "Dismiss" },
  critical_alert: { approve: "I'm on it", decline: null },
};
const UNDOABLE = new Set(["spam_filtered", "refund_approved", "refund_review", "kb_answered", "confirmed_resolved", "refund_status", "auto_closed", "answer_needed"]);

export function needsYouCount(db: Exec): number {
  return db.select({ n: sql<number>`count(*)` }).from(autopilotActions).where(eq(autopilotActions.status, "pending")).get()?.n ?? 0;
}

export function getAutopilotOverview() {
  const db = getDb();
  const settings = getSettings();
  const nowMs = now();
  autopilotSweep(db, nowMs, settings);
  const role = currentRole();
  const all = db.select().from(autopilotActions).orderBy(desc(autopilotActions.createdAt), desc(autopilotActions.id)).all();
  const ticketIds = [...new Set(all.map((a) => a.ticketId).filter((x): x is number => x != null))];
  const emailIds = [...new Set(all.map((a) => a.emailId).filter((x): x is number => x != null))];
  const tix = ticketIds.length ? db.select({ t: tickets, name: customers.name, email: customers.email }).from(tickets).innerJoin(customers, eq(customers.id, tickets.customerId)).where(inArray(tickets.id, ticketIds)).all() : [];
  const ems = emailIds.length ? db.select().from(emails).where(inArray(emails.id, emailIds)).all() : [];
  const tOf = (id: number | null) => tix.find((x) => x.t.id === id) ?? null;
  const eOf = (id: number | null) => ems.find((x) => x.id === id) ?? null;

  // One verdict per email: handled with no person involved, or not.
  const perEmail = new Map<number, boolean>();
  for (const a of all) {
    if (a.emailId == null) continue;
    const touchless = a.status === "done" && a.decidedBy === "autopilot";
    perEmail.set(a.emailId, (perEmail.get(a.emailId) ?? true) && touchless);
  }
  const handled = perEmail.size;
  const touchless = [...perEmail.values()].filter(Boolean).length;
  const effective = all.filter((a) => a.status === "done" || a.status === "approved");
  const refunds = effective.filter((a) => a.plan.refund && (a.kind === "refund_approved" || a.kind === "refund_review"));
  const autoOnly = all.filter((a) => a.status === "done" && a.decidedBy === "autopilot");

  const base = (a: ActionRow) => {
    const tk = tOf(a.ticketId);
    const em = eOf(a.emailId);
    return {
      id: a.id,
      kind: a.kind,
      status: a.status,
      title: a.status === "pending" ? a.title : a.title.replace(/ needs your approval$/, "").replace(/\. Confirm\?$/, "").replace(/\?$/, ""),
      reasons: a.reasons,
      confidence: a.confidence,
      createdAt: a.createdAt.getTime(),
      decidedAt: a.decidedAt?.getTime() ?? null,
      decidedBy: a.decidedBy,
      decidedVia: a.decidedVia,
      ticketId: a.ticketId,
      ticketLabel: a.ticketId ? TICKET_LABEL(a.ticketId) : null,
      incidentId: a.incidentId,
      customerName: tk?.name ?? em?.fromName ?? null,
      customerEmail: tk?.email ?? em?.fromEmail ?? null,
      emailSubject: em?.subject ?? tk?.t.title ?? null,
      emailPreview: em ? stripQuoted(em.body).replace(/\s+/g, " ").slice(0, 320) : null,
      reply: a.plan.reply?.body ?? null,
      refund: a.plan.refund ? fmtMoney(a.plan.refund.amount, a.plan.refund.currency) : null,
      facts: a.plan.facts ?? [],
    };
  };

  return {
    serverNow: nowMs,
    role,
    settings: settings.autopilot,
    stats: {
      emailsHandled: handled,
      touchless,
      needsPerson: handled - touchless,
      automationRate: handled ? Math.round((touchless / handled) * 100) : null,
      repliesSent: db.select({ n: sql<number>`count(*)` }).from(outboxMessages).where(eq(outboxMessages.sentBy, "autopilot")).get()?.n ?? 0,
      refundsIssued: refunds.length,
      refundsAutoUsd: Math.round(refunds.filter((a) => a.decidedBy === "autopilot").reduce((s, a) => s + amountInUsd(a.plan.refund!.amount, a.plan.refund!.currency), 0)),
      refundsAuto: refunds.filter((a) => a.decidedBy === "autopilot").length,
      autoResolved: autoOnly.filter((a) => a.plan.resolve).length,
      spamFiltered: autoOnly.filter((a) => a.kind === "spam_filtered").length,
      followUpsMerged: autoOnly.filter((a) => a.kind === "followup_merged").length,
      needsYou: all.filter((a) => a.status === "pending").length,
    },
    queue: all
      .filter((a) => a.status === "pending")
      .map((a) => {
        const tk = tOf(a.ticketId);
        const b = BUTTONS[a.kind] ?? { approve: a.plan.reply ? "Approve and send" : "Approve", decline: "Dismiss" };
        return {
          ...base(a),
          priority: tk?.t.effectivePriority ?? null,
          slaDeadline: tk?.t.slaDeadline.getTime() ?? null,
          // A refund card with no refund in its plan (wrong owner, order not found) only sends a message.
          approveLabel: a.kind === "refund_review" && !a.plan.refund ? "Send this reply" : b.approve,
          declineLabel: a.kind === "refund_review" && !a.plan.declineReply ? "Dismiss" : b.decline,
          needsText: a.plan.reply != null && !a.plan.reply.body.trim(),
          editable: a.plan.reply != null,
          locked: !!tk && tk.t.department === "operations" && role === "support",
        };
      })
      .sort((a, b) => prio(b.priority) - prio(a.priority) || a.createdAt - b.createdAt),
    feed: all
      .filter((a) => a.status !== "pending")
      .sort((a, b) => (b.decidedAt ?? b.createdAt).getTime() - (a.decidedAt ?? a.createdAt).getTime() || b.id - a.id)
      .slice(0, 60)
      .map((a) => ({ ...base(a), canUndo: (a.status === "done" || a.status === "approved") && UNDOABLE.has(a.kind) })),
  };
}
const prio = (p: string | null) => (p === "critical" ? 3 : p === "high" ? 2 : p === "medium" ? 1 : 0);

export function listOutbox(db: Exec, ticketId: number) {
  return db
    .select()
    .from(outboxMessages)
    .where(eq(outboxMessages.ticketId, ticketId))
    .orderBy(desc(outboxMessages.createdAt), desc(outboxMessages.id))
    .all()
    .map((m) => ({ id: m.id, toEmail: m.toEmail, subject: m.subject, body: m.body, kind: m.kind, sentBy: m.sentBy, sentVia: m.sentVia, createdAt: m.createdAt.getTime() }));
}

export const incidentTitle = (db: Exec, incidentId: number) => (db.select().from(incidents).where(eq(incidents.id, incidentId)).get()?.title ?? "the reported problem").replace(/^Possible incident:\s*/i, "");
