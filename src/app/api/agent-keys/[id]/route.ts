import { accountFromRequest } from "@/server/auth/session";
import { revokeApiKey } from "@/server/auth/store";
import { fail, handle, idParam, ok } from "@/server/http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Revokes a key: the agent using it is cut off on its next call. */
export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const account = accountFromRequest(req);
  if (!account) return fail("Please log in to continue.", 401);
  const id = idParam((await ctx.params).id);
  return revokeApiKey(account.companyId, id) ? ok({ revoked: true }) : fail("Key not found", 404);
});
