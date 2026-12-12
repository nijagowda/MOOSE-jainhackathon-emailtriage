import { z } from "zod";
import { handle, idParam, ok, readJson } from "@/server/http";
import { applySharedDraft, generateSharedDraft } from "@/server/services/operations";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/** Write one reply for every affected customer (AI or template). Returns the text; nothing is saved or sent. */
export const POST = handle(async (_req: Request, ctx: Ctx) => ok(await generateSharedDraft(idParam((await ctx.params).id))));

const Body = z.object({ body: z.string().trim().min(20, "The reply is too short").max(10_000) });

/** Save the shared reply as a draft on every open ticket of this bug, personalised with each customer's first name. */
export const PUT = handle(async (req: Request, ctx: Ctx) => {
  const id = idParam((await ctx.params).id);
  const { body } = Body.parse(await readJson(req));
  return ok(applySharedDraft(id, body));
});
