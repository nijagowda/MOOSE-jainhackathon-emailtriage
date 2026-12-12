import { z } from "zod";
import { handle, idParam, ok, readJson } from "@/server/http";
import { resolveReview } from "@/server/services/pipeline";

export const dynamic = "force-dynamic";

const ReviewBody = z.discriminatedUnion("type", [
  z.object({ type: z.literal("merge"), ticketId: z.number().int().positive() }),
  z.object({ type: z.literal("new") }),
]);

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const id = idParam((await ctx.params).id);
  const action = ReviewBody.parse(await readJson(req));
  return ok(resolveReview(id, action));
});
