import { and, desc, eq, sql } from "drizzle-orm";
import { emails, replyDrafts, tickets, type TicketCategory, type TicketStatus, type Urgency, STATUSES } from "../db/schema";
import type { Exec, TicketRow } from "../db/types";
import { logActivity } from "./activity";
import { computeDeadline, computePriority, loadPolicies } from "./sla";
import { routeTicket } from "./routing";
import { URGENCY_RANK, maxUrgency } from "./rules";
import { cleanSubject } from "./normalize";
import type { Settings } from "./settings-defaults";
import type { Sentiment } from "../db/schema";
import { requireTeam } from "../tenant";
import { onOpsTicketStatus } from "./operations";

export interface TicketSeed {
  emailId: number;
  customerId: number;
  subject: string;
  receivedAt: number;
  category: TicketCategory;
  sentiment: Sentiment;
  urgency: Urgency;
  summary: string;
  amount: number | null;
  isContentlessFollowUp: boolean;
}

export const TICKET_LABEL = (id: number) => `TKT-${String(id).padStart(4, "0")}`;

export function createTicket(db: Exec, seed: TicketSeed, nowMs: number, settings: Settings, reason: string[]): TicketRow {
  const policies = loadPolicies(db);
  const createdAt = seed.receivedAt;
  const { deadline, policy, minutes } = computeDeadline(policies, seed.category, seed.urgency, createdAt);
  const title = (cleanSubject(seed.subject) || seed.summary).slice(0, 120);
  const base = {
    status: "new" as TicketStatus,
    createdAt: new Date(createdAt),
    slaDeadline: new Date(deadline),
    resolvedAt: null,
    baseUrgency: seed.urgency,
    followUpCount: 0,
  };
  const pr = computePriority(base, nowMs, settings.escalation);
  const route = routeTicket(seed.category, pr.priority, seed.amount, settings.routing);
  const row = db
    .insert(tickets)
    .values({
      customerId: seed.customerId,
      title,
      summary: seed.summary,
      category: seed.category,
      sentiment: seed.sentiment,
      baseUrgency: seed.urgency,
      effectivePriority: pr.priority,
      priorityReasons: pr.reasons,
      status: "new",
      department: route.department,
      routingReason: route.reason,
      followUpCount: 0,
      escalationLevel: pr.level,
      slaPolicyId: policy?.id ?? null,
      slaPolicyName: policy ? `${policy.name} (${minutes / 60}h)` : `Default (${minutes / 60}h)`,
      slaDeadline: new Date(deadline),
      createdAt: new Date(createdAt),
      lastActivityAt: new Date(seed.receivedAt),
    })
    .returning()
    .get();
  db.update(emails).set({ ticketId: row.id }).where(eq(emails.id, seed.emailId)).run();
  logActivity(db, {
    ticketId: row.id,
    emailId: seed.emailId,
    type: "created",
    actor: "system",
    message: `Ticket created as ${seed.category.replace("_", " ")} (${seed.urgency}). SLA: ${row.slaPolicyName}, due ${new Date(deadline).toISOString()}. Routed to ${route.department}.`,
    meta: { reasons: reason },
    at: nowMs,
  });
  if (pr.level > 0) {
    logActivity(db, {
      ticketId: row.id,
      type: "escalated",
      actor: "system",
      message: pr.level === 2 ? `Already past SLA deadline on arrival. Priority escalated to ${pr.priority}.` : `Arrived close to SLA deadline. Priority escalated to ${pr.priority}.`,
      idempotencyKey: `escalate:${row.id}:L${pr.level}`,
      at: nowMs,
    });
  }
  return row;
}

export interface MergeInput {
  emailId: number;
  receivedAt: number;
  category: TicketCategory;
  sentiment: Sentiment;
  urgency: Urgency;
  summary: string;
  amount: number | null;
  isContentlessFollowUp: boolean;
  explanation: string[];
  scores: unknown;
  actor: "system" | "user";
}

/**
 * Raises a ticket's base urgency for a system reason (e.g. it joined a critical incident).
 * Same guarantees as a merge: urgency only goes up, the SLA deadline may only tighten
 * (counted from the original creation time), and every change is logged.
 */
export function raiseBaseUrgency(db: Exec, ticketId: number, urgency: Urgency, reason: string, nowMs: number, settings: Settings): boolean {
  const t = db.select().from(tickets).where(eq(tickets.id, ticketId)).get();
  if (!t || t.status === "resolved" || URGENCY_RANK[urgency] <= URGENCY_RANK[t.baseUrgency]) return false;
  const candidate = computeDeadline(loadPolicies(db), t.category, urgency, t.createdAt.getTime());
  const tightened = candidate.deadline < t.slaDeadline.getTime();
  const slaDeadline = tightened ? new Date(candidate.deadline) : t.slaDeadline;
  const pr = computePriority({ status: t.status, createdAt: t.createdAt, slaDeadline, resolvedAt: null, baseUrgency: urgency, followUpCount: t.followUpCount }, nowMs, settings.escalation);
  const effectivePriority = URGENCY_RANK[pr.priority] > URGENCY_RANK[t.effectivePriority] ? pr.priority : t.effectivePriority;
  db.update(tickets)
    .set({
      baseUrgency: urgency,
      effectivePriority,
      priorityReasons: [...pr.reasons, reason],
      escalationLevel: Math.max(t.escalationLevel, pr.level),
      slaDeadline,
      ...(tightened ? { slaPolicyId: candidate.policy?.id ?? null, slaPolicyName: `${candidate.policy?.name ?? "Default"} (${candidate.minutes / 60}h)` } : {}),
    })
    .where(eq(tickets.id, ticketId))
    .run();
  logActivity(db, { ticketId, type: "urgency_reassessed", actor: "system", message: `Urgency ${t.baseUrgency} → ${urgency}: ${reason}`, at: nowMs });
  if (tightened) logActivity(db, { ticketId, type: "sla_tightened", actor: "system", message: `SLA deadline moved earlier to ${slaDeadline.toISOString()} (counted from original creation).`, at: nowMs });
  return true;
}

/**
 * Appends an email to an existing ticket. Rules: history is kept; last activity moves forward;
 * urgency can only go up; the SLA deadline is NEVER extended (it may only tighten if the new
 * urgency's policy, counted from the ORIGINAL creation time, is stricter); the reason is logged.
 */
export function mergeIntoTicket(db: Exec, ticketId: number, m: MergeInput, nowMs: number, settings: Settings): TicketRow {
  const t = db.select().from(tickets).where(eq(tickets.id, ticketId)).get();
  if (!t) throw new Error(`Ticket ${ticketId} not found`);

  const newBase = maxUrgency(t.baseUrgency, m.urgency);
  let category = t.category;
  if (t.category === "general_inquiry" && m.category !== "general_inquiry" && !m.isContentlessFollowUp) category = m.category;

  const candidate = computeDeadline(loadPolicies(db), category, newBase, t.createdAt.getTime());
  const tightened = candidate.deadline < t.slaDeadline.getTime();
  const slaDeadline = tightened ? new Date(candidate.deadline) : t.slaDeadline;

  const reopened = t.status === "resolved";
  const baseSummary = t.summary.split("\n\nLatest update:")[0];
  const summary = m.isContentlessFollowUp ? t.summary : `${baseSummary}\n\nLatest update: ${m.summary}`;
  const followUpCount = t.followUpCount + 1;
  const lastActivityAt = new Date(Math.max(t.lastActivityAt.getTime(), m.receivedAt));

  const pr = computePriority({ status: reopened ? "new" : t.status, createdAt: t.createdAt, slaDeadline, resolvedAt: null, baseUrgency: newBase, followUpCount }, nowMs, settings.escalation);
  const effectivePriority = URGENCY_RANK[pr.priority] > URGENCY_RANK[t.effectivePriority] ? pr.priority : t.effectivePriority;
  const route = routeTicket(category, effectivePriority, m.amount, settings.routing);
  // Tickets handed to Operations stay there; otherwise only a senior-review route overrides the original team.
  const department = t.department === "operations" ? t.department : route.department === "senior_review" || t.department == null ? route.department : t.department;

  const updated = db
    .update(tickets)
    .set({
      category,
      sentiment: m.sentiment,
      baseUrgency: newBase,
      effectivePriority,
      priorityReasons: pr.reasons,
      escalationLevel: Math.max(t.escalationLevel, pr.level),
      followUpCount,
      lastActivityAt,
      summary,
      slaDeadline,
      ...(tightened ? { slaPolicyId: candidate.policy?.id ?? null, slaPolicyName: `${candidate.policy?.name ?? "Default"} (${candidate.minutes / 60}h)` } : {}),
      department,
      routingReason: department === t.department ? t.routingReason : route.reason,
      ...(reopened ? { status: "new" as const, resolvedAt: null } : {}),
    })
    .where(eq(tickets.id, ticketId))
    .returning()
    .get();
  db.update(emails).set({ ticketId }).where(eq(emails.id, m.emailId)).run();

  logActivity(db, {
    ticketId,
    emailId: m.emailId,
    type: "merged",
    actor: m.actor,
    message: `Follow-up #${followUpCount} merged into this ticket. ${m.explanation[0] ?? ""}`,
    meta: { explanation: m.explanation, scores: m.scores },
    at: nowMs,
  });
  if (newBase !== t.baseUrgency) {
    logActivity(db, { ticketId, type: "urgency_reassessed", actor: "system", message: `Urgency reassessed after follow-up: ${t.baseUrgency} → ${newBase}.`, at: nowMs });
  }
  if (effectivePriority !== t.effectivePriority) {
    logActivity(db, { ticketId, type: "priority_changed", actor: "system", message: `Priority ${t.effectivePriority} → ${effectivePriority}. ${pr.reasons.at(-1) ?? ""}`, at: nowMs });
  }
  if (tightened) {
    logActivity(db, { ticketId, type: "sla_tightened", actor: "system", message: `SLA deadline moved earlier to ${slaDeadline.toISOString()} because urgency rose to ${newBase} (counted from original creation).`, at: nowMs });
  } else {
    logActivity(db, { ticketId, type: "sla_preserved", actor: "system", message: `SLA deadline preserved (${t.slaDeadline.toISOString()}); follow-ups never reset it.`, at: nowMs });
  }
  if (reopened) {
    logActivity(db, { ticketId, type: "reopened", actor: "system", message: "Customer replied to a resolved ticket within the reopen window → reopened. Original SLA deadline kept.", at: nowMs });
  }
  if (category !== t.category) {
    logActivity(db, { ticketId, type: "category_changed", actor: "system", message: `Category refined: ${t.category} → ${category}.`, at: nowMs });
  }
  return updated;
}

export function changeStatus(db: Exec, ticketId: number, to: TicketStatus, nowMs: number, actor: "user" | "system" = "user"): TicketRow {
  if (!STATUSES.includes(to)) throw new Error(`Invalid status ${to}`);
  const t = db.select().from(tickets).where(eq(tickets.id, ticketId)).get();
  if (!t) throw new Error(`Ticket ${ticketId} not found`);
  if (actor === "user" && t.department === "operations") requireTeam("operations", "move or resolve tickets handed to Operations");
  if (t.status === to) return t;
  const updated = db
    .update(tickets)
    .set({
      status: to,
      resolvedAt: to === "resolved" ? new Date(nowMs) : null,
      lastActivityAt: new Date(Math.max(nowMs, t.lastActivityAt.getTime())),
    })
    .where(eq(tickets.id, ticketId))
    .returning()
    .get();
  const label = (s: string) => s.replace("_", " ");
  let msg = `Status changed: ${label(t.status)} → ${label(to)}.`;
  if (to === "resolved") msg += nowMs <= t.slaDeadline.getTime() ? " Resolved within SLA." : " Resolved after the SLA deadline (missed).";
  if (t.status === "resolved") msg += " Ticket reopened; original SLA deadline kept.";
  logActivity(db, { ticketId, type: to === "resolved" ? "resolved" : "status_changed", actor, message: msg, at: nowMs });
  onOpsTicketStatus(db, t, to, nowMs, actor);
  return updated;
}

export function saveDraft(
  db: Exec,
  ticketId: number,
  body: string,
  source: "ai" | "template" | "human",
  provider: string | null,
  warnings: string[],
  nowMs: number,
) {
  const t = db.select().from(tickets).where(eq(tickets.id, ticketId)).get();
  if (!t) throw new Error(`Ticket ${ticketId} not found`);
  const last = db
    .select({ v: sql<number>`coalesce(max(${replyDrafts.version}), 0)` })
    .from(replyDrafts)
    .where(eq(replyDrafts.ticketId, ticketId))
    .get();
  const version = (last?.v ?? 0) + 1;
  const row = db.insert(replyDrafts).values({ ticketId, body, source, provider, warnings, version, createdAt: new Date(nowMs) }).returning().get();
  logActivity(db, {
    ticketId,
    type: "draft_saved",
    actor: source === "human" ? "user" : "ai",
    message: `Reply draft v${version} ${source === "human" ? "edited by agent" : source === "ai" ? `generated by ${provider}` : "generated from template"}${warnings.length ? ` (${warnings.length} warning${warnings.length > 1 ? "s" : ""})` : ""}.`,
    at: nowMs,
  });
  if (t.status === "new") changeStatus(db, ticketId, "draft_ready", nowMs, "system");
  return row;
}

export function latestDraft(db: Exec, ticketId: number) {
  return db.select().from(replyDrafts).where(and(eq(replyDrafts.ticketId, ticketId))).orderBy(desc(replyDrafts.version)).get() ?? null;
}
