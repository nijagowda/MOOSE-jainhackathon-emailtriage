import { z } from "zod";
import { NextResponse } from "next/server";
import { fail, handlePublic, readJson } from "@/server/http";
import { createSession, registerCompany } from "@/server/auth/store";
import { clientIp, rateLimited, setSessionCookie } from "@/server/auth/session";

export const dynamic = "force-dynamic";

const Body = z.object({
  companyName: z.string().trim().min(2, "Company name must be at least 2 characters").max(80),
  name: z.string().trim().min(2, "Your name must be at least 2 characters").max(80),
  email: z.email("Enter a valid email address").max(200),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

/** Creates a company workspace and its first (admin) user, then logs them in. */
export const POST = handlePublic(async (req: Request) => {
  if (rateLimited(`register:${clientIp(req)}`, 10)) return fail("Too many attempts. Please wait a few minutes and try again.", 429);
  const body = Body.parse(await readJson(req));
  const account = registerCompany(body);
  const res = NextResponse.json({ ok: true, data: { companyName: account.companyName } });
  setSessionCookie(res, createSession(account.userId));
  return res;
});
