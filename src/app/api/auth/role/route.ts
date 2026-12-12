import { z } from "zod";
import { fail, handle, ok, readJson } from "@/server/http";
import { setSessionRole } from "@/server/auth/store";
import { accountFromRequest, rateLimited, tokenFromRequest } from "@/server/auth/session";
import { TEAM_ROLES } from "@/server/tenant";

export const dynamic = "force-dynamic";

const Body = z.object({ role: z.enum(TEAM_ROLES), password: z.string().max(200).optional() });

/**
 * Switch the team this login session works as: Support or Operations.
 * Operations needs the account password again (not in the demo) and lasts 30 minutes.
 */
export const POST = handle(async (req: Request) => {
  const { role, password } = Body.parse(await readJson(req));
  const account = accountFromRequest(req);
  if (!account) return fail("Please log in to continue.", 401);
  if (role === "operations" && password && rateLimited(`ops:${account.userId}`, 5)) {
    return fail("Too many wrong passwords. Wait a few minutes and try again.", 429);
  }
  const r = setSessionRole(tokenFromRequest(req), role, password);
  if (r.ok) return ok({ role, opsUntil: r.opsUntil });
  if (r.reason === "password_required") return fail("Enter your password to switch to Operations.", 403, { code: "password_required" });
  if (r.reason === "wrong_password") return fail("That password isn't right.", 403, { code: "wrong_password" });
  return fail("Please log in to continue.", 401);
});
