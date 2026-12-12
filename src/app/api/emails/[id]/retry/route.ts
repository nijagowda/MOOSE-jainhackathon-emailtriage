import { fail, handle, idParam, ok } from "@/server/http";
import { retryFailed } from "@/server/services/pipeline";

export const dynamic = "force-dynamic";

export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const n = retryFailed(idParam((await ctx.params).id));
  return n ? ok({ requeued: n }) : fail("Email is not in a failed state", 409);
});
