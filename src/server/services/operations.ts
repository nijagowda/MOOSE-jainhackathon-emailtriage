import { asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import { customers, incidents, opsUpdates, replyDrafts, tickets, type TicketStatus } from "../db/schema";
import type { Exec, TicketRow } from "../db/types";
import { REPLY_SYSTEM, sanitizeForPrompt } from "../ai/prompts";
import { callJson, configuredProviders } from "../ai/providers";
import { currentRole, requireTeam } from "../tenant";
import { now } from "./clock";
import { checkDraft } from "./replies";
import { getSettings } from "./settings";
import { changeStatus, saveDraft, TICKET_LABEL } from "./tickets";
import { onIncidentFixed, onIncidentJoined } from "./autopilot";

/**
 * Operations team workflow. When several different customers report the same bug (a cross-customer incident),
 * their tickets are handed to Operations: Support can still read them, but only Operations can move, reply to
 * or resolve them. Every step is written to a short "Recent updates" timeline (ops_updates).
 */

export const INC_LABEL = (id: number) => `INC-${id}`;
const STATUS_TEXT: Record<TicketStatus, string> = { new: "New", draft_ready: "Draft Ready", ticket_created: "Ticket Created", resolved: "Resolved" };

type OpsActor = "system" | "support" | "operations";
const actorNow = (): OpsActor => currentRole() ?? "system";

export function logOps(db: Exec, u: { incidentId?: number | null; ticketId?: number | null; kind: string; message: string; actor?: OpsActor; at: number }) {
  db.insert(opsUpdates)
    .values({ incidentId: u.incidentId ?? null, ticketId: u.ticketId ?? null, kind: u.kind, actor: u.actor ?? actorNow(), message: u.message, createdAt: new Date(u.at) })
    .run();
}

const customerName = (db: Exec, customerId: number) => {
  const c = db.select().from(customers).where(eq(customers.id, customerId)).get();
  return c?.name ?? c?.email ?? "customer";
};

/** Called when tickets join an incident: route them to Operations and record it. */
export function handToOperations(db: Exec, incidentId: number, joined: TicketRow[], totalCustomers: number, created: boolean, nowMs: number) {
  const inc = db.select().from(incidents).where(eq(incidents.id, incidentId)).get();
  if (!inc) return;
  for (const t of joined) {
    db.update(tickets)
      .set({ department: "operations", routingReason: `Same bug reported by ${totalCustomers} customers: handed to the Operations team (${INC_LABEL(incidentId)}).` })
      .where(eq(tickets.id, t.id))
      .run();
  }
  const title = inc.title.replace(/^Possible incident:\s*/i, "");
  // Autopilot tells each newly affected customer, once, that the outage is known.
  onIncidentJoined(db, incidentId, title, joined, totalCustomers, nowMs);
  if (created) {
    logOps(db, {
      incidentId,
      kind: "handed_over",
      actor: "system",
      message: `New bug sent to Operations: "${title}". Reported by ${totalCustomers} customers (${joined.map((t) => TICKET_LABEL(t.id)).join(", ")}).`,
      at: nowMs,
    });
    return;
  }
  for (const t of joined) {
    logOps(db, { incidentId, ticketId: t.id, kind: "customer_joined", actor: "system", message: `Another customer reported "${title}": ${TICKET_LABEL(t.id)} (${customerName(db, t.customerId)}). ${totalCustomers} customers affected.`, at: nowMs });
  }
  if (inc.status === "resolved") {
    db.update(incidents).set({ status: "open" }).where(eq(incidents.id, incidentId)).run();
    logOps(db, { incidentId, kind: "reopened", actor: "system", message: `${INC_LABEL(incidentId)} reopened: a new customer reported the same bug after it was resolved.`, at: nowMs });
  }
}

/** Records status changes on Operations tickets and keeps the incident's status in step with its tickets. */
export function onOpsTicketStatus(db: Exec, before: TicketRow, to: TicketStatus, nowMs: number, actor: "user" | "system") {
  if (before.department !== "operations" || !before.incidentId) return;
  const who = actor === "system" ? "system" : actorNow();
  const name = customerName(db, before.customerId);
  const reopened = before.status === "resolved";
  // Keep the timeline short: automatic moves (e.g. New → Draft Ready when a draft is saved) are already covered by their own update.
  if (actor === "system" && !reopened && to !== "resolved") return syncIncidentStatus(db, before.incidentId, nowMs);
  logOps(db, {
    incidentId: before.incidentId,
    ticketId: before.id,
    kind: reopened ? "ticket_reopened" : to === "resolved" ? "ticket_resolved" : "ticket_moved",
    actor: who,
    message: reopened
      ? `${TICKET_LABEL(before.id)} (${name}) reopened: the customer wrote again.`
      : `${TICKET_LABEL(before.id)} (${name}) ${to === "resolved" ? "resolved" : `moved to ${STATUS_TEXT[to]}`}${who === "operations" ? " by Operations" : ""}.`,
    at: nowMs,
  });
  syncIncidentStatus(db, before.incidentId, nowMs);
}

/** An incident is resolved exactly when every linked customer ticket is resolved. */
export function syncIncidentStatus(db: Exec, incidentId: number, nowMs: number) {
  const inc = db.select().from(incidents).where(eq(incidents.id, incidentId)).get();
  if (!inc) return;
  const members = db.select({ status: tickets.status }).from(tickets).where(eq(tickets.incidentId, incidentId)).all();
  const allDone = members.length > 0 && members.every((m) => m.status === "resolved");
  if (allDone && inc.status !== "resolved") {
    db.update(incidents).set({ status: "resolved" }).where(eq(incidents.id, incidentId)).run();
    logOps(db, { incidentId, kind: "incident_resolved", actor: actorNow(), message: `${INC_LABEL(incidentId)} resolved: all ${members.length} customer tickets are closed.`, at: nowMs });
  } else if (!allDone && inc.status === "resolved") {
    db.update(incidents).set({ status: "open" }).where(eq(incidents.id, incidentId)).run();
  }
}

// ---------- read model ----------

export function listOperations() {
  const db = getDb();
  const nowMs = now();
  const incs = db.select().from(incidents).orderBy(desc(incidents.lastReportedAt)).all();
  const all = incs.length
    ? db
        .select({ t: tickets, name: customers.name, email: customers.email })
        .from(tickets)
        .innerJoin(customers, eq(customers.id, tickets.customerId))
        .where(inArray(tickets.incidentId, incs.map((i) => i.id)))
        .orderBy(asc(tickets.createdAt))
        .all()
    : [];
  const drafted = new Set(
    all.length
      ? db
          .select({ id: replyDrafts.ticketId })
          .from(replyDrafts)
          .where(inArray(replyDrafts.ticketId, all.map((r) => r.t.id)))
          .all()
          .map((d) => d.id)
      : [],
  );
  const items = incs
    .map((i) => {
      const rows = all.filter((r) => r.t.incidentId === i.id && r.t.department === "operations");
      return {
        id: i.id,
        label: INC_LABEL(i.id),
        title: i.title.replace(/^Possible incident:\s*/i, ""),
        summary: i.summary,
        severity: i.severity,
        status: i.status,
        suggestedInvestigation: i.suggestedInvestigation,
        firstReportedAt: i.firstReportedAt.getTime(),
        lastReportedAt: i.lastReportedAt.getTime(),
        affectedCustomers: new Set(rows.map((r) => r.t.customerId)).size,
        openTickets: rows.filter((r) => r.t.status !== "resolved").length,
        tickets: rows.map(({ t, name, email }) => ({
          id: t.id,
          label: TICKET_LABEL(t.id),
          title: t.title,
          customerName: name,
          customerEmail: email,
          status: t.status,
          priority: t.effectivePriority,
          slaDeadline: t.slaDeadline.getTime(),
          createdAt: t.createdAt.getTime(),
          resolvedAt: t.resolvedAt?.getTime() ?? null,
          followUpCount: t.followUpCount,
          hasDraft: drafted.has(t.id),
        })),
      };
    })
    .filter((i) => i.tickets.length > 0);
  return { serverNow: nowMs, role: currentRole(), incidents: items, updates: listOpsUpdates(30) };
}

export function listOpsUpdates(limit = 30) {
  return getDb()
    .select()
    .from(opsUpdates)
    .orderBy(desc(opsUpdates.createdAt), desc(opsUpdates.id))
    .limit(limit)
    .all()
    .map((u) => ({ id: u.id, incidentId: u.incidentId, incidentLabel: u.incidentId ? INC_LABEL(u.incidentId) : null, ticketId: u.ticketId, kind: u.kind, actor: u.actor, message: u.message, createdAt: u.createdAt.getTime() }));
}

// ---------- one reply for every affected customer ----------

export const NAME_TOKEN = "{{first_name}}";
const SharedReply = z.object({ reply: z.string().min(20).max(3000) });

function openMembers(db: Exec, incidentId: number) {
  const inc = db.select().from(incidents).where(eq(incidents.id, incidentId)).get();
  if (!inc) throw new Error("Incident not found");
  const rows = db
    .select({ t: tickets, name: customers.name })
    .from(tickets)
    .innerJoin(customers, eq(customers.id, tickets.customerId))
    .where(eq(tickets.incidentId, incidentId))
    .all()
    .filter((r) => r.t.department === "operations");
  return { inc, rows, open: rows.filter((r) => r.t.status !== "resolved") };
}

function sharedTemplate(title: string): string {
  return `Hi ${NAME_TOKEN},\n\nThank you for reporting this, and I'm sorry for the trouble. Several customers have reported the same problem ("${title}"), and our operations team is actively working on it.\n\nThere's nothing more you need to do right now. If you have any extra details, such as screenshots or the exact error message, simply reply to this email and we'll add them to the investigation.\n\nWe'll update you as soon as it's resolved.\n\nBest regards,\nCustomer Support Team`;
}

/** Writes one reply for all customers affected by an incident (AI, or a safe template). Nothing is saved or sent. */
export async function generateSharedDraft(incidentId: number) {
  requireTeam("operations", "write the shared reply for this bug");
  const db = getDb();
  const { inc, rows } = openMembers(db, incidentId);
  const title = inc.title.replace(/^Possible incident:\s*/i, "");
  let errorNote: string | null = null;
  for (const provider of configuredProviders()) {
    try {
      const user = `This ONE reply will be sent to every customer affected by the same problem (${rows.length} customers). Start it with "Hi ${NAME_TOKEN}," exactly, and do not mention any single customer's details.\nIncident: ${sanitizeForPrompt(title, 200)}\nSummary: ${sanitizeForPrompt(inc.summary, 600)}\nSeverity: ${inc.severity}\nExample customer reports:\n${rows
        .slice(0, 3)
        .map((r) => `- ${sanitizeForPrompt(r.t.summary, 300)}`)
        .join("\n")}`;
      const r = await callJson(provider, REPLY_SYSTEM, user, "reasoning", getSettings().ai.timeoutMs);
      const parsed = SharedReply.safeParse(r.data);
      if (!parsed.success) throw new Error(`${provider} reply failed validation`);
      let body = parsed.data.reply.trim();
      if (!body.includes(NAME_TOKEN)) body = `Hi ${NAME_TOKEN},\n\n${body.replace(/^(hi|hello|dear)\b[^\n]*\n+/i, "")}`;
      return { body, source: "ai" as const, provider: `${provider}:${r.model}`, warnings: checkDraft(body) };
    } catch (e) {
      errorNote = (e as Error).message;
    }
  }
  const body = sharedTemplate(title);
  return { body, source: "template" as const, provider: null, warnings: errorNote ? [`AI unavailable, template used: ${errorNote.slice(0, 200)}`] : [] };
}

/** Saves the shared reply as a draft on every open ticket of the incident, with each customer's first name filled in. */
export function applySharedDraft(incidentId: number, body: string) {
  requireTeam("operations", "save the shared reply for this bug");
  const db = getDb();
  const nowMs = now();
  return db.transaction((tx) => {
    const { open } = openMembers(tx, incidentId);
    if (!open.length) throw new Error("Refused: every ticket of this bug is already resolved");
    for (const { t, name } of open) {
      const first = name?.trim().split(/\s+/)[0] || "there";
      const text = body.split(NAME_TOKEN).join(first);
      saveDraft(tx, t.id, text, "human", null, checkDraft(text), nowMs);
    }
    logOps(tx, { incidentId, kind: "shared_draft", message: `Shared reply drafted for ${open.length} customer${open.length === 1 ? "" : "s"} (${open.map((r) => TICKET_LABEL(r.t.id)).join(", ")}).`, at: nowMs });
    return { saved: open.length, ticketIds: open.map((r) => r.t.id) };
  });
}

/** Resolves every open ticket of the incident (Operations only). */
export function resolveIncident(incidentId: number) {
  requireTeam("operations", "resolve this bug");
  const db = getDb();
  const nowMs = now();
  return db.transaction((tx) => {
    const { inc, open } = openMembers(tx, incidentId);
    // One click: every affected customer is told it is fixed, then every ticket is closed.
    const notified = onIncidentFixed(tx, incidentId, inc.title.replace(/^Possible incident:\s*/i, ""), open.map((r) => r.t), nowMs);
    if (notified) logOps(tx, { incidentId, kind: "customers_notified", message: `${notified} affected customer${notified === 1 ? "" : "s"} told automatically that ${INC_LABEL(incidentId)} is fixed.`, at: nowMs });
    for (const { t } of open) changeStatus(tx, t.id, "resolved", nowMs, "user");
    syncIncidentStatus(tx, incidentId, nowMs);
    return { resolved: open.length, notified };
  });
}
