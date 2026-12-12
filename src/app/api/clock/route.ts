import { z } from "zod";
import { handle, ok, readJson } from "@/server/http";
import { getDb } from "@/server/db/client";
import { clockOffset, now } from "@/server/services/clock";
import { getSettings, setClockOffset } from "@/server/services/settings";
import { escalationSweep } from "@/server/services/sla";
import { autopilotSweep } from "@/server/services/autopilot";

export const dynamic = "force-dynamic";

export const GET = handle(() => ok({ now: now(), offsetMs: clockOffset() }));

const ClockBody = z.union([
  z.object({ advanceMinutes: z.number().int().min(1).max(60 * 24 * 14) }),
  z.object({ reset: z.literal(true) }),
]);

/** Demo mode: move the application clock forward to show SLA escalation without waiting hours. */
export const POST = handle(async (req: Request) => {
  const body = ClockBody.parse(await readJson(req));
  setClockOffset("reset" in body ? 0 : clockOffset() + body.advanceMinutes * 60_000);
  const { escalated } = escalationSweep(getDb(), now(), getSettings());
  const auto = autopilotSweep(getDb(), now(), getSettings());
  return ok({ now: now(), offsetMs: clockOffset(), escalated, ...auto });
});
