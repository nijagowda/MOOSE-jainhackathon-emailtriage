/**
 * Server start-up hook: resumes any emails left pending by a restart and runs the idempotent
 * SLA escalation sweep every 30 s (reads also sweep, so the board is correct even between ticks).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.TURSO_DATABASE_URL || process.env.TURSO_AUTH_TOKEN) return;
  const g = globalThis as unknown as { __escalationTimer?: NodeJS.Timeout };
  if (g.__escalationTimer) return;
  const { getDb } = await import("./server/db/client");
  const { escalationSweep } = await import("./server/services/sla");
  const { getSettings } = await import("./server/services/settings");
  const { now } = await import("./server/services/clock");
  const { kickProcessing } = await import("./server/services/pipeline");
  const { autopilotSweep } = await import("./server/services/autopilot");
  getDb();
  void kickProcessing();
  g.__escalationTimer = setInterval(() => {
    try {
      escalationSweep(getDb(), now(), getSettings());
      autopilotSweep(getDb(), now(), getSettings());
    } catch (e) {
      console.error("[escalation] sweep failed", e);
    }
  }, 30_000);
}
