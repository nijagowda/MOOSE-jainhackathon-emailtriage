import { z } from "zod";
import { NextResponse } from "next/server";
import { fail, handlePublic, readJson } from "@/server/http";
import { checkLogin, createSession } from "@/server/auth/store";
import { clientIp, rateLimited, setSessionCookie } from "@/server/auth/session";

export const dynamic = "force-dynamic";

const Body = z.object({ email: z.string().trim().min(1, "Enter your email").max(200), password: z.string().min(1, "Enter your password").max(200) });

export const POST = handlePublic(async (req: Request) => {
  const body = Body.parse(await readJson(req));
  if (rateLimited(`login:${clientIp(req)}`, 20) || rateLimited(`login:${body.email.toLowerCase()}`, 8)) {
    return fail("Too many login attempts. Please wait a few minutes and try again.", 429);
  }
  const account = checkLogin(body.email, body.password);
  // Same message for unknown email and wrong password, so nobody can probe which emails have accounts.
  if (!account) return fail("That email and password don't match an account.", 401);
  const res = NextResponse.json({ ok: true, data: { companyName: account.companyName } });
  setSessionCookie(res, createSession(account.userId));
  return res;
});
