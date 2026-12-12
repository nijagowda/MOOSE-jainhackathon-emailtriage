import { and, eq, ne } from "drizzle-orm";
import { slaPolicies, tickets, type TicketCategory, type Urgency } from "../db/schema";
import type { Exec, SlaPolicyRow, TicketRow } from "../db/types";
import { logActivity } from "./activity";
import { URGENCY_RANK, bumpUrgency, maxUrgency } from "./rules";
import type { Settings } from "./settings-defaults";

export const MINUTE = 60_000;

export type SlaState = "on_track" | "at_risk" | "breached" | "met" | "missed";

/**
 * Precedence rule: every enabled policy whose category and urgency match (null = wildcard) applies,
 * and the policy giving the SHORTEST resolution time wins. A critical bug therefore gets the 4h
 * "critical" policy rather than the 24h "bug" policy.
 */
export function selectPolicy(policies: SlaPolicyRow[], category: TicketCategory, urgency: Urgency): SlaPolicyRow | null {
  const matching = policies.filter(
    (p) => p.enabled && (p.category == null || p.category === category) && (p.urgency == null || p.urgency === urgency),
  );
  if (matching.length === 0) return null;
  return matching.reduce((a, b) => (b.resolutionMinutes < a.resolutionMinutes ? b : a));
}

export const FALLBACK_MINUTES = 48 * 60;

export function computeDeadline(policies: SlaPolicyRow[], category: TicketCategory, urgency: Urgency, createdAt: number) {
  const policy = selectPolicy(policies, category, urgency);
  const minutes = policy?.resolutionMinutes ?? FALLBACK_MINUTES;
  return { deadline: createdAt + minutes * MINUTE, policy, minutes };
}

export function loadPolicies(db: Exec): SlaPolicyRow[] {
  return db.select().from(slaPolicies).all();
}

export function slaState(
  t: Pick<TicketRow, "status" | "createdAt" | "slaDeadline" | "resolvedAt">,
  nowMs: number,
  atRiskFraction: number,
): SlaState {
  const deadline = t.slaDeadline.getTime();
  if (t.status === "resolved" && t.resolvedAt) return t.resolvedAt.getTime() <= deadline ? "met" : "missed";
  const remaining = deadline - nowMs;
  if (remaining <= 0) return "breached";
  const window = deadline - t.createdAt.getTime();
  if (window > 0 && remaining <= window * atRiskFraction) return "at_risk";
  return "on_track";
}

/**
 * Effective priority = base urgency, raised (never lowered) by follow-ups and SLA pressure.
 * Pure function so it is easy to test and to explain in the UI.
 */
export function computePriority(
  t: Pick<TicketRow, "status" | "createdAt" | "slaDeadline" | "resolvedAt" | "baseUrgency" | "followUpCount">,
  nowMs: number,
  esc: Settings["escalation"],
) {
  const reasons: string[] = [`Base urgency: ${t.baseUrgency}.`];
  let p: Urgency = t.baseUrgency;
  if (t.followUpCount >= esc.followUpBumpCount) {
    const next = bumpUrgency(p);
    if (next !== p) reasons.push(`${t.followUpCount} follow-ups from the customer → raised to ${next}.`);
    p = next;
  }
  let level = 0;
  const state = slaState(t, nowMs, esc.atRiskFraction);
  if (state === "breached") {
    level = 2;
    if (p !== "critical") reasons.push("SLA deadline breached → escalated to critical.");
    p = "critical";
  } else if (state === "at_risk") {
    level = 1;
    const next = maxUrgency(p, "high");
    reasons.push(
      `Less than ${Math.round(esc.atRiskFraction * 100)}% of the SLA window left → approaching breach${next !== p ? `, raised to ${next}` : ""}.`,
    );
    p = next;
  }
  return { priority: p, level, reasons, state };
}

/**
 * Idempotent escalation sweep over open tickets. Running it any number of times produces the same
 * database state and at most one activity entry per (ticket, escalation level).
 */
export function escalationSweep(db: Exec, nowMs: number, settings: Settings): { escalated: number } {
  let escalated = 0;
  const open = db.select().from(tickets).where(ne(tickets.status, "resolved")).all();
  for (const t of open) {
    const { priority, level, reasons } = computePriority(t, nowMs, settings.escalation);
    const newPriority = URGENCY_RANK[priority] > URGENCY_RANK[t.effectivePriority] ? priority : t.effectivePriority;
    const newLevel = Math.max(level, t.escalationLevel);
    if (newPriority === t.effectivePriority && newLevel === t.escalationLevel) continue;
    db.update(tickets)
      .set({ effectivePriority: newPriority, escalationLevel: newLevel, priorityReasons: reasons })
      .where(and(eq(tickets.id, t.id), ne(tickets.status, "resolved")))
      .run();
    if (newLevel > t.escalationLevel) {
      const created = logActivity(db, {
        ticketId: t.id,
        type: "escalated",
        actor: "system",
        message:
          newLevel === 2
            ? `SLA breached (deadline ${t.slaDeadline.toISOString()}). Priority escalated to ${newPriority}.`
            : `Approaching SLA breach. Priority escalated to ${newPriority}.`,
        meta: { level: newLevel, from: t.effectivePriority, to: newPriority },
        idempotencyKey: `escalate:${t.id}:L${newLevel}`,
        at: nowMs,
      });
      if (created) escalated++;
    } else if (newPriority !== t.effectivePriority) {
      logActivity(db, {
        ticketId: t.id,
        type: "priority_changed",
        actor: "system",
        message: `Priority raised from ${t.effectivePriority} to ${newPriority}. ${reasons.at(-1) ?? ""}`,
        idempotencyKey: `priority:${t.id}:${newPriority}`,
        at: nowMs,
      });
    }
  }
  return { escalated };
}
