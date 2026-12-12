import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import {
  activityLogs,
  customers,
  duplicateSuppressions,
  emailAnalyses,
  emailIdentifiers,
  emails,
  incidents,
  replyDrafts,
  slaPolicies,
  threadMatches,
  tickets,
  URGENCIES,
} from "../db/schema";
import { now } from "./clock";
import { getSettings } from "./settings";
import { escalationSweep, slaState } from "./sla";
import { URGENCY_RANK } from "./rules";
import { TICKET_LABEL } from "./tickets";
import { autopilotSweep, listOutbox, needsYouCount } from "./autopilot";

/** Every read path first runs the idempotent escalation sweep, so what you see is current. */
function fresh() {
  const db = getDb();
  const settings = getSettings();
  const t = now();
  escalationSweep(db, t, settings);
  autopilotSweep(db, t, settings);
  return { db, settings, t };
}

export function listTickets() {
  const { db, settings, t } = fresh();
  const rows = db
    .select({ ticket: tickets, customerName: customers.name, customerEmail: customers.email })
    .from(tickets)
    .innerJoin(customers, eq(customers.id, tickets.customerId))
    .all();
  return {
    serverNow: t,
    tickets: rows.map(({ ticket: k, customerName, customerEmail }) => ({
      id: k.id,
      label: TICKET_LABEL(k.id),
      title: k.title,
      summary: k.summary,
      category: k.category,
      sentiment: k.sentiment,
      baseUrgency: k.baseUrgency,
      priority: k.effectivePriority,
      priorityRank: URGENCY_RANK[k.effectivePriority],
      status: k.status,
      department: k.department,
      followUpCount: k.followUpCount,
      escalationLevel: k.escalationLevel,
      customerName,
      customerEmail,
      incidentId: k.incidentId,
      createdAt: k.createdAt.getTime(),
      lastActivityAt: k.lastActivityAt.getTime(),
      slaDeadline: k.slaDeadline.getTime(),
      resolvedAt: k.resolvedAt?.getTime() ?? null,
      slaState: slaState(k, t, settings.escalation.atRiskFraction),
    })),
  };
}

export function getTicketDetail(id: number) {
  const { db, settings, t } = fresh();
  const k = db.select().from(tickets).where(eq(tickets.id, id)).get();
  if (!k) return null;
  const customer = db.select().from(customers).where(eq(customers.id, k.customerId)).get()!;
  const thread = db.select().from(emails).where(eq(emails.ticketId, id)).orderBy(asc(emails.receivedAt), asc(emails.id)).all();
  const ids = thread.map((e) => e.id);
  const analyses = ids.length ? db.select().from(emailAnalyses).where(inArray(emailAnalyses.emailId, ids)).all() : [];
  const idents = ids.length ? db.select().from(emailIdentifiers).where(inArray(emailIdentifiers.emailId, ids)).all() : [];
  const matches = ids.length ? db.select().from(threadMatches).where(inArray(threadMatches.emailId, ids)).orderBy(desc(threadMatches.id)).all() : [];
  const drafts = db.select().from(replyDrafts).where(eq(replyDrafts.ticketId, id)).orderBy(desc(replyDrafts.version)).all();
  const activity = db.select().from(activityLogs).where(eq(activityLogs.ticketId, id)).orderBy(desc(activityLogs.createdAt), desc(activityLogs.id)).all();
  const incident = k.incidentId ? db.select().from(incidents).where(eq(incidents.id, k.incidentId)).get() : null;
  const related = incident ? db.select({ id: tickets.id, title: tickets.title, customerId: tickets.customerId }).from(tickets).where(eq(tickets.incidentId, incident.id)).all() : [];
  const otherOpen = db
    .select({ id: tickets.id, title: tickets.title, status: tickets.status })
    .from(tickets)
    .where(and(eq(tickets.customerId, k.customerId), sql`${tickets.id} != ${id}`))
    .orderBy(desc(tickets.lastActivityAt))
    .all();
  return {
    serverNow: t,
    ticket: {
      ...k,
      label: TICKET_LABEL(k.id),
      createdAt: k.createdAt.getTime(),
      lastActivityAt: k.lastActivityAt.getTime(),
      slaDeadline: k.slaDeadline.getTime(),
      resolvedAt: k.resolvedAt?.getTime() ?? null,
      slaState: slaState(k, t, settings.escalation.atRiskFraction),
      atRiskFraction: settings.escalation.atRiskFraction,
    },
    customer,
    thread: thread.map((e) => ({
      ...e,
      receivedAt: e.receivedAt.getTime(),
      analysis: analyses.find((a) => a.emailId === e.id) ?? null,
      identifiers: idents.filter((i) => i.emailId === e.id),
      match: matches.find((m) => m.emailId === e.id) ?? null,
    })),
    drafts: drafts.map((d) => ({ ...d, createdAt: d.createdAt.getTime() })),
    sent: listOutbox(db, id),
    activity: activity.map((a) => ({ ...a, createdAt: a.createdAt.getTime() })),
    incident: incident ? { ...incident, relatedTickets: related.map((r) => ({ ...r, label: TICKET_LABEL(r.id) })) } : null,
    otherTickets: otherOpen.map((o) => ({ ...o, label: TICKET_LABEL(o.id) })),
  };
}

export function listEmails() {
  const db = getDb();
  const rows = db
    .select({ email: emails, analysis: emailAnalyses })
    .from(emails)
    .leftJoin(emailAnalyses, eq(emailAnalyses.emailId, emails.id))
    .orderBy(desc(emails.receivedAt), desc(emails.id))
    .all();
  const reviewIds = rows.filter((r) => r.email.status === "needs_review").map((r) => r.email.id);
  const reviewMatches = reviewIds.length ? db.select().from(threadMatches).where(and(inArray(threadMatches.emailId, reviewIds), eq(threadMatches.decision, "needs_review"))).all() : [];
  const customerTickets = reviewIds.length
    ? db
        .select({ id: tickets.id, title: tickets.title, status: tickets.status, customerId: tickets.customerId })
        .from(tickets)
        .where(inArray(tickets.customerId, rows.filter((r) => r.email.status === "needs_review").map((r) => r.email.customerId)))
        .all()
    : [];
  const dupCounts = db
    .select({ id: duplicateSuppressions.originalEmailId, n: sql<number>`count(*)` })
    .from(duplicateSuppressions)
    .groupBy(duplicateSuppressions.originalEmailId)
    .all();
  return {
    serverNow: now(),
    emails: rows.map(({ email: e, analysis: a }) => ({
      id: e.id,
      messageId: e.messageId,
      fromName: e.fromName,
      fromEmail: e.fromEmail,
      subject: e.subject,
      preview: e.body.slice(0, 160),
      receivedAt: e.receivedAt.getTime(),
      source: e.source,
      status: e.status,
      attempts: e.attempts,
      lastError: e.lastError,
      ticketId: e.ticketId,
      ticketLabel: e.ticketId ? TICKET_LABEL(e.ticketId) : null,
      duplicatesSuppressed: dupCounts.find((d) => d.id === e.id)?.n ?? 0,
      analysis: a
        ? {
            category: a.category,
            categorySource: a.categorySource,
            sentiment: a.sentiment,
            urgency: a.finalUrgency,
            summary: a.summary,
            provider: a.provider,
            model: a.model,
            injectionSuspected: a.injectionSuspected,
            isFollowUp: a.isFollowUp,
            reasoningTags: a.reasoningTags,
          }
        : null,
      review:
        e.status === "needs_review"
          ? {
              suggestedTicketId: reviewMatches.find((m) => m.emailId === e.id)?.candidateTicketId ?? null,
              explanation: reviewMatches.find((m) => m.emailId === e.id)?.explanation ?? [],
              options: customerTickets.filter((t) => t.customerId === e.customerId).map((t) => ({ id: t.id, label: TICKET_LABEL(t.id), title: t.title, status: t.status })),
            }
          : null,
    })),
  };
}

export function getEmailDetail(id: number) {
  const db = getDb();
  const e = db.select().from(emails).where(eq(emails.id, id)).get();
  if (!e) return null;
  return {
    ...e,
    receivedAt: e.receivedAt.getTime(),
    analysis: db.select().from(emailAnalyses).where(eq(emailAnalyses.emailId, id)).get() ?? null,
    identifiers: db.select().from(emailIdentifiers).where(eq(emailIdentifiers.emailId, id)).all(),
    matches: db.select().from(threadMatches).where(eq(threadMatches.emailId, id)).orderBy(desc(threadMatches.id)).all(),
    duplicates: db.select().from(duplicateSuppressions).where(eq(duplicateSuppressions.originalEmailId, id)).all(),
  };
}

export function getMetrics() {
  const { db, settings, t } = fresh();
  const count = (q: { n: number } | undefined) => q?.n ?? 0;
  const allTickets = db.select().from(tickets).all();
  const states = allTickets.map((k) => ({ k, s: slaState(k, t, settings.escalation.atRiskFraction) }));
  const open = states.filter(({ k }) => k.status !== "resolved");
  const resolved = states.filter(({ k }) => k.status === "resolved");
  const met = resolved.filter(({ s }) => s === "met").length;
  const missed = resolved.filter(({ s }) => s === "missed").length;
  const breachedOpen = open.filter(({ s }) => s === "breached").length;
  const evaluated = met + missed + breachedOpen;

  const analyses = db.select({ category: emailAnalyses.category, provider: emailAnalyses.provider, latency: emailAnalyses.latencyMs }).from(emailAnalyses).all();
  const byCat = Object.fromEntries(["bug_report", "refund_request", "general_inquiry", "spam"].map((c) => [c, analyses.filter((a) => a.category === c).length]));
  const latencies = analyses.map((a) => a.latency).filter((x): x is number => x != null);
  const emailStatus = db.select({ status: emails.status, n: sql<number>`count(*)` }).from(emails).groupBy(emails.status).all();
  const statusCount = (s: string) => emailStatus.find((x) => x.status === s)?.n ?? 0;
  const recent = db
    .select({ a: activityLogs, title: tickets.title })
    .from(activityLogs)
    .leftJoin(tickets, eq(tickets.id, activityLogs.ticketId))
    .orderBy(desc(activityLogs.createdAt), desc(activityLogs.id))
    .limit(14)
    .all();
  const merged = count(db.select({ n: sql<number>`count(*)` }).from(threadMatches).where(inArray(threadMatches.decision, ["auto_merged", "review_merged"])).get());

  return {
    serverNow: t,
    clockOffsetMs: settings.demo.clockOffsetMs,
    totals: {
      emailsReceived: statusCount("processed") + statusCount("needs_review") + statusCount("pending") + statusCount("processing") + statusCount("failed"),
      emailsProcessed: statusCount("processed") + statusCount("needs_review"),
      pending: statusCount("pending") + statusCount("processing"),
      failed: statusCount("failed"),
      needsReview: statusCount("needs_review"),
      openTickets: open.length,
      criticalOpen: open.filter(({ k }) => k.effectivePriority === "critical").length,
      resolved: resolved.length,
      duplicatesPrevented: count(db.select({ n: sql<number>`count(*)` }).from(duplicateSuppressions).get()),
      followUpsMerged: merged,
      slaBreaches: breachedOpen + missed,
      breachedOpen,
      atRisk: open.filter(({ s }) => s === "at_risk").length,
      slaCompliance: evaluated ? Math.round((met / evaluated) * 1000) / 10 : null,
      slaEvaluated: evaluated,
      spam: byCat.spam,
      needsYou: needsYouCount(db),
      autopilotOn: settings.autopilot.enabled ? 1 : 0,
      openIncidents: count(db.select({ n: sql<number>`count(*)` }).from(incidents).where(eq(incidents.status, "open")).get()),
    },
    categoryDistribution: byCat,
    priorityDistribution: Object.fromEntries(URGENCIES.map((u) => [u, open.filter(({ k }) => k.effectivePriority === u).length])),
    statusDistribution: Object.fromEntries(["new", "draft_ready", "ticket_created", "resolved"].map((s) => [s, allTickets.filter((k) => k.status === s).length])),
    ai: {
      byProvider: Object.fromEntries(["gemini", "groq", "rules"].map((p) => [p, analyses.filter((a) => a.provider === p).length])),
      avgLatencyMs: latencies.length ? Math.round(latencies.reduce((s, x) => s + x, 0) / latencies.length) : null,
    },
    recentActivity: recent.map(({ a, title }) => ({ id: a.id, ticketId: a.ticketId, ticketLabel: a.ticketId ? TICKET_LABEL(a.ticketId) : null, title, type: a.type, actor: a.actor, message: a.message, createdAt: a.createdAt.getTime() })),
  };
}

export function listIncidents() {
  const { db } = fresh();
  const all = db.select().from(incidents).orderBy(desc(incidents.lastReportedAt)).all();
  return all.map((i) => {
    const rel = db
      .select({ id: tickets.id, title: tickets.title, customer: customers.email, priority: tickets.effectivePriority, status: tickets.status })
      .from(tickets)
      .innerJoin(customers, eq(customers.id, tickets.customerId))
      .where(eq(tickets.incidentId, i.id))
      .all();
    return {
      ...i,
      firstReportedAt: i.firstReportedAt.getTime(),
      lastReportedAt: i.lastReportedAt.getTime(),
      createdAt: i.createdAt.getTime(),
      affectedCustomers: new Set(rel.map((r) => r.customer)).size,
      tickets: rel.map((r) => ({ ...r, label: TICKET_LABEL(r.id) })),
    };
  });
}

export function listPolicies() {
  return getDb().select().from(slaPolicies).orderBy(asc(slaPolicies.resolutionMinutes)).all();
}
