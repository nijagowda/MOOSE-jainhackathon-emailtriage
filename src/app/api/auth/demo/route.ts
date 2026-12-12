import { NextResponse } from "next/server";
import { fail, handlePublic } from "@/server/http";
import { createSession, demoAccount } from "@/server/auth/store";
import { clientIp, rateLimited, setSessionCookie } from "@/server/auth/session";

export const dynamic = "force-dynamic";

/** One click into the shared demo workspace, so judges can try ResolveIQ without registering. */
export const POST = handlePublic(async (req: Request) => {
  if (rateLimited(`demo:${clientIp(req)}`, 30)) return fail("Too many attempts. Please wait a few minutes and try again.", 429);
  const account = demoAccount();
  const res = NextResponse.json({ ok: true, data: { companyName: account.companyName } });
  setSessionCookie(res, createSession(account.userId));
  return res;
});
