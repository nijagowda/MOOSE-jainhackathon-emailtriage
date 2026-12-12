import type { NextResponse } from "next/server";
import { SESSION_MAX_AGE_S, accountForSession, type Account } from "./store";

export const SESSION_COOKIE = "riq_session";

/** Reads the session cookie from a raw request (API routes). */
export function tokenFromRequest(req: Request): string | null {
  const header = req.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === SESSION_COOKIE) return decodeURIComponent(v.join("="));
  }
  return null;
}

export function accountFromRequest(req: Request): Account | null {
  return accountForSession(tokenFromRequest(req));
}

/** httpOnly: invisible to page scripts. SameSite=Lax: not sent on cross-site POSTs (CSRF). */
export function setSessionCookie(res: NextResponse, token: string) {
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_S,
  });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
}

/** Simple in-memory limiter for login/registration attempts: N tries per window per key. */
const attempts = new Map<string, { n: number; until: number }>();
export function rateLimited(key: string, max = 10, windowMs = 10 * 60_000): boolean {
  const nowMs = Date.now();
  const a = attempts.get(key);
  if (!a || a.until < nowMs) {
    attempts.set(key, { n: 1, until: nowMs + windowMs });
    return false;
  }
  a.n += 1;
  return a.n > max;
}

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}
