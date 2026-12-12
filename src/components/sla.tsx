"use client";

import { SlaBadge } from "./badges";
import { fmtDuration, liveSlaState } from "@/lib/format";

/** Countdown computed from stored absolute deadlines and the server clock — survives refreshes/restarts. */
export function SlaCountdown({
  t,
  nowMs,
  atRisk = 0.25,
}: {
  t: { status: string; createdAt: number; slaDeadline: number; resolvedAt: number | null };
  nowMs: number;
  atRisk?: number;
}) {
  const state = liveSlaState(t, nowMs, atRisk);
  if (state === "met" || state === "missed") return <SlaBadge state={state} />;
  const remaining = t.slaDeadline - nowMs;
  return <SlaBadge state={state}>{remaining >= 0 ? `${fmtDuration(remaining)} left` : `${fmtDuration(-remaining)} overdue`}</SlaBadge>;
}

export function SlaBar({ t, nowMs }: { t: { createdAt: number; slaDeadline: number; resolvedAt: number | null; status: string }; nowMs: number }) {
  const end = t.status === "resolved" && t.resolvedAt ? t.resolvedAt : nowMs;
  const window = t.slaDeadline - t.createdAt;
  const used = Math.max(0, Math.min(1, (end - t.createdAt) / (window || 1)));
  const state = liveSlaState(t, nowMs);
  const color = state === "breached" || state === "missed" ? "bg-red-500" : state === "at_risk" ? "bg-amber-500" : state === "met" ? "bg-emerald-500" : "bg-zinc-800";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
      <div className={`h-full ${color}`} style={{ width: `${Math.round(used * 100)}%` }} />
    </div>
  );
}
