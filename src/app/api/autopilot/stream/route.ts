import { after } from "next/server";
import { z } from "zod";
import { handle, ok, readJson } from "@/server/http";
import { kickProcessing } from "@/server/services/pipeline";
import { streamRestart, streamStatus, streamTick } from "@/server/services/stream";
import { bindTenant } from "@/server/tenant";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = handle(() => ok(streamStatus()));

const Body = z.object({ action: z.enum(["tick", "restart"]) });

/** Live inbox demo: "tick" delivers the next scripted email; "restart" clears the workspace and rewinds. */
export const POST = handle(async (req: Request) => {
  const { action } = Body.parse(await readJson(req));
  if (action === "restart") return ok({ ...streamRestart(), accepted: 0, done: false, duplicate: false, subject: null });
  const r = streamTick();
  if (r.accepted) after(bindTenant(kickProcessing));
  return ok(r);
});
