import { and, eq, gte, inArray, lte, ne } from "drizzle-orm";
import { emails, embeddings, incidents, tickets } from "../db/schema";
import type { Exec, TicketRow } from "../db/types";
import { logActivity } from "./activity";
import { URGENCY_RANK } from "./rules";
import { cosine, fromBuffer, lexicalCosine, lexicalVector } from "./similarity";
import { stripQuoted } from "./normalize";
import { errorCodes } from "./error-codes";
import type { Settings } from "./settings-defaults";
import { handToOperations } from "./operations";

const INCIDENT_EMBEDDING_STRONG = 0.88;

const INCIDENT_EMBEDDING_WITH_WORDS = 0.85;

/**
 * Cross-customer incident detection. Tickets from DIFFERENT customers describing the same technical
 * problem within a time window are linked to one incident. Customer tickets are never merged together.
 */
export function detectIncident(db: Exec, ticket: TicketRow, nowMs: number, cfg: Settings["incidents"]): number | null {
  if (ticket.category !== "bug_report") return null;
  const windowMs = cfg.windowMinutes * 60_000;
  const from = new Date(ticket.createdAt.getTime() - windowMs);
  const to = new Date(ticket.createdAt.getTime() + windowMs);
  const peers = db
    .select()
    .from(tickets)
    .where(and(eq(tickets.category, "bug_report"), ne(tickets.id, ticket.id), ne(tickets.customerId, ticket.customerId), gte(tickets.createdAt, from), lte(tickets.createdAt, to)))
    .all();
  if (peers.length + 1 < cfg.minCustomers) return null;

  const allIds = [ticket.id, ...peers.map((p) => p.id)];
  const firstEmails = db.select({ id: emails.id, ticketId: emails.ticketId, subject: emails.subject, body: emails.body, receivedAt: emails.receivedAt }).from(emails).where(inArray(emails.ticketId, allIds)).all();
  const vecs = new Map(
    firstEmails.length
      ? db
          .select()
          .from(embeddings)
          .where(inArray(embeddings.emailId, firstEmails.map((e) => e.id)))
          .all()
          .map((v) => [v.emailId, v])
      : [],
  );
  const textOf = (tid: number) => {
    const es = firstEmails.filter((e) => e.ticketId === tid).sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
    return es[0];
  };
  const base = textOf(ticket.id);
  if (!base) return null;
  const baseLex = lexicalVector(`${base.subject}\n${stripQuoted(base.body)}`);
  const baseVec = vecs.get(base.id);
  const baseCodes = errorCodes(`${base.subject}\n${stripQuoted(base.body)}`);

  const similar = peers.filter((p) => {
    const e = textOf(p.id);
    if (!e) return false;
    const v = vecs.get(e.id);
    const peerText = `${e.subject}\n${stripQuoted(e.body)}`;
    if ([...errorCodes(peerText)].some((c) => baseCodes.has(c))) return true; // same quoted error code
    const lex = lexicalCosine(baseLex, lexicalVector(peerText));
    if (baseVec && v && v.model === baseVec.model) {
      // Any two bug reports score ~0.8 raw cosine on general-purpose embeddings, so "same incident" needs
      // very high similarity, or high similarity plus shared vocabulary. Measured on the dev set: true incident
      // pairs 0.87–0.95, unrelated bug pairs ≤ 0.872 with low word overlap.
      const emb = cosine(fromBuffer(baseVec.vector), fromBuffer(v.vector));
      return emb >= INCIDENT_EMBEDDING_STRONG || (emb >= INCIDENT_EMBEDDING_WITH_WORDS && lex >= cfg.similarityThreshold);
    }
    return lex >= cfg.similarityThreshold;
  });
  const cluster = [ticket, ...similar];
  const customers = new Set(cluster.map((t) => t.customerId));
  if (customers.size < cfg.minCustomers) return null;

  let incidentId = cluster.find((t) => t.incidentId)?.incidentId ?? null;
  const created = incidentId == null;
  const severity = cluster.reduce((s, t) => (URGENCY_RANK[t.effectivePriority] > URGENCY_RANK[s] ? t.effectivePriority : s), ticket.effectivePriority);
  const first = Math.min(...cluster.map((t) => t.createdAt.getTime()));
  const last = Math.max(...cluster.map((t) => t.createdAt.getTime()));
  if (!incidentId) {
    const inc = db
      .insert(incidents)
      .values({
        title: `Possible incident: ${ticket.title}`.slice(0, 140),
        summary: `${customers.size} different customers reported a similar problem within ${cfg.windowMinutes} minutes. Example: ${ticket.summary.split("\n")[0]}`,
        severity: URGENCY_RANK[severity] >= 2 ? severity : "high",
        status: "open",
        suggestedInvestigation: "Check recent deployments, error-rate dashboards and third-party status (payment gateway, auth provider) for the affected feature; reply to affected customers with a shared status update.",
        firstReportedAt: new Date(first),
        lastReportedAt: new Date(last),
        createdAt: new Date(nowMs),
      })
      .returning()
      .get();
    incidentId = inc.id;
  } else {
    const inc = db.select().from(incidents).where(eq(incidents.id, incidentId)).get();
    if (inc) {
      db.update(incidents)
        .set({
          lastReportedAt: new Date(Math.max(inc.lastReportedAt.getTime(), last)),
          firstReportedAt: new Date(Math.min(inc.firstReportedAt.getTime(), first)),
          severity: URGENCY_RANK[severity] > URGENCY_RANK[inc.severity] ? severity : inc.severity,
        })
        .where(eq(incidents.id, incidentId))
        .run();
    }
  }
  const joined = cluster.filter((t) => t.incidentId !== incidentId);
  for (const t of cluster) {
    if (t.incidentId === incidentId) continue;
    db.update(tickets).set({ incidentId }).where(eq(tickets.id, t.id)).run();
    logActivity(db, {
      ticketId: t.id,
      type: "incident_linked",
      actor: "system",
      message: `Linked to incident INC-${incidentId}: ${customers.size} customers report a similar problem. Tickets stay separate per customer.`,
      idempotencyKey: `incident:${incidentId}:${t.id}`,
      at: nowMs,
    });
  }
  if (joined.length) handToOperations(db, incidentId, joined, customers.size, created, nowMs);
  return incidentId;
}
