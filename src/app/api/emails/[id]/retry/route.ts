import { fail, handle, idParam, ok } from "@/server/http";
import { retryFailed, kickProcessing } from "@/server/services/pipeline";
import { after } from "next/server";
import { bindTenant } from "@/server/tenant";
import { tursoEnabled } from "@/server/turso";

export const dynamic = "force-dynamic";

export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const n = retryFailed(idParam((await ctx.params).id));
  if (n && tursoEnabled()) after(bindTenant(kickProcessing));
  return n ? ok({ requeued: n }) : fail("Email is not in a failed state", 409);
});
