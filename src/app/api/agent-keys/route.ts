import { z } from "zod";
import { accountFromRequest } from "@/server/auth/session";
import { API_KEY_SCOPES, createApiKey, listApiKeys } from "@/server/auth/store";
import { fail, handle, ok, readJson } from "@/server/http";
import { TEAM_ROLES } from "@/server/tenant";

export const dynamic = "force-dynamic";

/** API keys that let an AI agent (Claude Code, Cursor, ...) work in this workspace over MCP. */
export const GET = handle((req: Request) => {
  const account = accountFromRequest(req);
  if (!account) return fail("Please log in to continue.", 401);
  return ok({ keys: listApiKeys(account.companyId) });
});

const Body = z.object({
  name: z.string().trim().min(1, "Give the key a name").max(60),
  role: z.enum(TEAM_ROLES),
  scope: z.enum(API_KEY_SCOPES),
});

/** Creates a key. The key is returned once and never stored in plain text. */
export const POST = handle(async (req: Request) => {
  const account = accountFromRequest(req);
  if (!account) return fail("Please log in to continue.", 401);
  const input = Body.parse(await readJson(req));
  // An Operations key acts with Operations rights, so only someone working as Operations right now (password re-checked) can make one.
  if (input.role === "operations" && account.role !== "operations") {
    return fail("Switch to Operations first to create an Operations key. It asks for your password.", 403);
  }
  return ok(createApiKey(account.companyId, account.userId, input), 201);
});
