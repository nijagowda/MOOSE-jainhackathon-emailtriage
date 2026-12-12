import { and, eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { autopilotActions, tickets, type AutopilotPlan } from "../db/schema";
import { currentAgent, currentRole, requireTeam } from "../tenant";
import { logActivity } from "./activity";
import { executePlan, type Sender } from "./autopilot";
import { replySubject } from "./autopilot-templates";
import { now } from "./clock";
import { reverseRefund } from "./orders";
import { rescueSpam, resolveReview } from "./pipeline";
import { changeStatus, TICKET_LABEL } from "./tickets";

/** " (via Claude Code key \"x\")" when an AI agent acted over MCP. */
const viaText = () => (currentAgent() ? ` (via AI agent "${currentAgent()}")` : "");

const who = (): Sender => (currentRole() === "operations" ? "operations" : "support");

/** A person answers an item in the Needs-you queue, or undoes something autopilot did. */
export function decideAction(id: number, decision: "approve" | "decline" | "undo", body?: string) {
  const db = getDb();
  const a = db.select().from(autopilotActions).where(eq(autopilotActions.id, id)).get();
  if (!a) throw new Error("Action not found");
  const t = a.ticketId ? db.select().from(tickets).where(eq(tickets.id, a.ticketId)).get() : undefined;
  if (t?.department === "operations") requireTeam("operations", "decide on tickets handed to Operations");
  const nowMs = now();
  const by = who();
  const mark = (status: "approved" | "declined" | "undone") => db.update(autopilotActions).set({ status, decidedBy: by, decidedVia: currentAgent(), decidedAt: new Date(nowMs) }).where(eq(autopilotActions.id, id)).run();

  if (decision === "undo") {
    if (a.status !== "done" && a.status !== "approved") throw new Error("Refused: only completed actions can be undone");
    if (a.kind === "spam_filtered") {
      if (!a.emailId) throw new Error("Refused: nothing to undo");
      const ticketId = rescueSpam(a.emailId);
      mark("undone");
      return { status: "undone", ticketId, note: "The email now has a ticket." };
    }
    db.transaction((tx) => {
      if (a.plan.refund) reverseRefund(tx, a.plan.refund.orderId, a.plan.refund.amount);
      if (t && (a.plan.resolve || a.plan.refund)) {
        const cur = tx.select().from(tickets).where(eq(tickets.id, t.id)).get();
        if (cur?.status === "resolved") changeStatus(tx, t.id, "ticket_created", nowMs, "user");
        logActivity(tx, { ticketId: t.id, type: "autopilot_undone", actor: "user", message: `A person${viaText()} undid: ${a.title}.${a.plan.refund ? " The refund was reversed in the order system." : ""}${a.plan.reply ? " The email that was already sent cannot be recalled." : ""}`, at: nowMs });
      }
      tx.update(autopilotActions).set({ status: "undone", decidedBy: by, decidedVia: currentAgent(), decidedAt: new Date(nowMs) }).where(eq(autopilotActions.id, id)).run();
    });
    return { status: "undone", ticketId: t?.id ?? null, note: a.plan.reply ? "Undone. The email already sent cannot be recalled." : "Undone." };
  }

  if (a.status !== "pending") throw new Error("Refused: this item has already been decided");

  if (a.kind === "thread_review") {
    if (!a.emailId) throw new Error("Refused: email missing");
    if (decision === "approve" && !a.ticketId) throw new Error("Refused: there is no suggested ticket to merge into");
    resolveReview(a.emailId, decision === "approve" ? { type: "merge", ticketId: a.ticketId! } : { type: "new" }); // also closes this queue item
    return { status: decision === "approve" ? "approved" : "declined", ticketId: a.ticketId, note: decision === "approve" ? "Merged into the existing ticket." : "Opened as a new ticket." };
  }
  if (a.kind === "spam_filtered") {
    if (decision === "approve") {
      mark("approved");
      return { status: "approved", ticketId: null, note: "Kept as spam." };
    }
    const ticketId = a.emailId ? rescueSpam(a.emailId) : null;
    mark("declined");
    return { status: "declined", ticketId, note: "Not spam: a ticket was created." };
  }

  if (decision === "decline") {
    db.transaction((tx) => {
      if (a.plan.declineReply) executePlan(tx, a, { reply: a.plan.declineReply, resolve: true }, nowMs, by);
      tx.update(autopilotActions).set({ status: "declined", decidedBy: by, decidedVia: currentAgent(), decidedAt: new Date(nowMs) }).where(eq(autopilotActions.id, id)).run();
      if (t) logActivity(tx, { ticketId: t.id, type: "autopilot_declined", actor: "user", message: `A person${viaText()} declined: ${a.title}.${a.plan.declineReply ? " The customer was told and the ticket closed." : " The ticket stays open for manual handling."}`, at: nowMs });
    });
    return { status: "declined", ticketId: t?.id ?? null, note: a.plan.declineReply ? "Declined. The customer was told and the ticket closed." : "Dismissed. The ticket stays open on the board." };
  }

  const plan: AutopilotPlan = { ...a.plan };
  if (plan.reply) {
    const text = (body ?? plan.reply.body).trim();
    if (!text) throw new Error("Refused: write the reply before sending");
    if (text.length > 5000) throw new Error("Refused: the reply is too long");
    plan.reply = { ...plan.reply, body: text };
  }
  db.transaction((tx) => {
    executePlan(tx, a, plan, nowMs, by);
    tx.update(autopilotActions).set({ status: "approved", plan, decidedBy: by, decidedVia: currentAgent(), decidedAt: new Date(nowMs) }).where(eq(autopilotActions.id, id)).run();
  });
  return { status: "approved", ticketId: t?.id ?? null, note: plan.refund ? "Refund issued, customer told, ticket closed." : plan.reply ? (plan.resolve ? "Reply sent and ticket closed." : "Reply sent.") : "Done." };
}

/** A person sends a reply straight from a ticket (simulated send, recorded in the outbox). */
export function sendManualReply(ticketId: number, body: string, resolve: boolean) {
  const db = getDb();
  const t = db.select().from(tickets).where(eq(tickets.id, ticketId)).get();
  if (!t) throw new Error("Ticket not found");
  if (t.department === "operations") requireTeam("operations", "reply on tickets handed to Operations");
  const text = body.trim();
  if (text.length < 5) throw new Error("Refused: write the reply before sending");
  const nowMs = now();
  db.transaction((tx) => {
    executePlan(tx, { id: null, kind: "manual_reply", ticketId }, { reply: { subject: replySubject(t.title, TICKET_LABEL(t.id)), body: text }, resolve, setStatus: "ticket_created" }, nowMs, who());
    // Anything autopilot was waiting on for this ticket is settled by the person's own reply.
    tx.update(autopilotActions).set({ status: "approved", decidedBy: who(), decidedVia: currentAgent(), decidedAt: new Date(nowMs) }).where(and(eq(autopilotActions.ticketId, ticketId), eq(autopilotActions.status, "pending"))).run();
  });
  return { sent: true, resolved: resolve };
}
