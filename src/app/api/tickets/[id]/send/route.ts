import { z } from "zod";
import { handle, idParam, ok, readJson } from "@/server/http";
import { sendManualReply } from "@/server/services/autopilot-decide";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({ body: z.string().min(5).max(5000), resolve: z.boolean().default(false) });

/** Sends a person's reply from the ticket page (simulated send, stored in the outbox). */
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const id = idParam((await ctx.params).id);
  const { body, resolve } = Body.parse(await readJson(req));
  return ok(sendManualReply(id, body, resolve));
});
