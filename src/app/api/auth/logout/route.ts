import { NextResponse } from "next/server";
import { handlePublic } from "@/server/http";
import { deleteSession } from "@/server/auth/store";
import { clearSessionCookie, tokenFromRequest } from "@/server/auth/session";

export const dynamic = "force-dynamic";

export const POST = handlePublic(async (req: Request) => {
  deleteSession(tokenFromRequest(req));
  const res = NextResponse.json({ ok: true, data: { loggedOut: true } });
  clearSessionCookie(res);
  return res;
});
