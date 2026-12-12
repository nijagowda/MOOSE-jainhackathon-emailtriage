export type Urgency = "critical" | "high" | "medium" | "low";
export type Category = "bug_report" | "refund_request" | "general_inquiry" | "spam";
export type Status = "new" | "draft_ready" | "ticket_created" | "resolved";
export type SlaState = "on_track" | "at_risk" | "breached" | "met" | "missed";

export const CATEGORY_LABEL: Record<Category, string> = {
  bug_report: "Bug Report",
  refund_request: "Refund Request",
  general_inquiry: "General Inquiry",
  spam: "Spam",
};
export const STATUS_LABEL: Record<Status, string> = {
  new: "New",
  draft_ready: "Draft Ready",
  ticket_created: "Ticket Created",
  resolved: "Resolved",
};
export const STATUSES: Status[] = ["new", "draft_ready", "ticket_created", "resolved"];
export const URGENCY_ORDER: Urgency[] = ["critical", "high", "medium", "low"];
/** Email types are identities: one fixed hue each (checked with the dataviz palette validator), always shown beside the name. */
export const CATEGORY_COLOR: Record<Category, string> = { bug_report: "#257de0", refund_request: "#f47230", general_inquiry: "#00b894", spam: "#a1a1aa" };
/** Urgency is ordered: one hue from light (low) to dark (critical), validated as an ordinal ramp. */
export const URGENCY_COLOR: Record<Urgency, string> = { low: "#f0a07a", medium: "#e56a4a", high: "#c93a2e", critical: "#8f1d1d" };
export const DEPARTMENT_LABEL: Record<string, string> = {
  engineering: "Engineering",
  finance: "Finance",
  support: "Customer Support",
  senior_review: "Senior Review",
  operations: "Operations",
};
export const SLA_LABEL: Record<SlaState, string> = {
  on_track: "On track",
  at_risk: "At risk",
  breached: "Breached",
  met: "Met",
  missed: "Missed",
};

export function cn(...xs: Array<string | false | null | undefined>) {
  return xs.filter(Boolean).join(" ");
}

export function fmtDuration(ms: number): string {
  const neg = ms < 0;
  let s = Math.floor(Math.abs(ms) / 1000);
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  const core = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m ${String(s).padStart(2, "0")}s`;
  return neg ? `-${core}` : core;
}

export function fmtRelative(ts: number, nowMs: number): string {
  const diff = nowMs - ts;
  const abs = Math.abs(diff);
  const unit = abs < 60_000 ? "just now" : abs < 3_600_000 ? `${Math.round(abs / 60_000)}m` : abs < 86_400_000 ? `${Math.round(abs / 3_600_000)}h` : `${Math.round(abs / 86_400_000)}d`;
  if (unit === "just now") return unit;
  return diff >= 0 ? `${unit} ago` : `in ${unit}`;
}

export function fmtDateTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Live SLA state on the client (mirrors the server rule) so countdown colours change without refetching. */
export function liveSlaState(t: { status: string; createdAt: number; slaDeadline: number; resolvedAt: number | null }, nowMs: number, atRisk = 0.25): SlaState {
  if (t.status === "resolved" && t.resolvedAt) return t.resolvedAt <= t.slaDeadline ? "met" : "missed";
  const remaining = t.slaDeadline - nowMs;
  if (remaining <= 0) return "breached";
  const window = t.slaDeadline - t.createdAt;
  return window > 0 && remaining <= window * atRisk ? "at_risk" : "on_track";
}
