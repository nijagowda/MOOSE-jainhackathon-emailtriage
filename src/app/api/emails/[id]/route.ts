import { fail, handle, idParam, ok } from "@/server/http";
import { getEmailDetail } from "@/server/services/queries";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const d = getEmailDetail(idParam((await ctx.params).id));
  return d ? ok(d) : fail("Email not found", 404);
});
