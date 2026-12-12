import { z } from "zod";
import { fail, handle, ok, readJson } from "@/server/http";
import { setSessionRole } from "@/server/auth/store";
import { tokenFromRequest } from "@/server/auth/session";
import { TEAM_ROLES } from "@/server/tenant";

export const dynamic = "force-dynamic";

const Body = z.object({ role: z.enum(TEAM_ROLES) });

/** Switch the team this login session works as: Support or Operations. */
export const POST = handle(async (req: Request) => {
  const { role } = Body.parse(await readJson(req));
  if (!setSessionRole(tokenFromRequest(req), role)) return fail("Please log in to continue.", 401);
  return ok({ role });
});
