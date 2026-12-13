import { NextResponse } from "next/server";
import { withSnapshot, WriteConflict } from "./turso";
import { ZodError } from "zod";
import { accountFromRequest } from "./auth/session";
import { AuthError } from "./auth/store";
import { ForbiddenError, runAsTenant } from "./tenant";

/** Uniform API envelope: { ok: true, data } | { ok: false, error, details? } */
export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

export function fail(error: string, status = 400, details?: unknown) {
  return NextResponse.json({ ok: false, error, details }, { status });
}

function toResponse(e: unknown) {
  if (e instanceof WriteConflict) return fail(e.message, 409);
  if (e instanceof ZodError) return fail("Validation failed", 400, e.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  if (e instanceof AuthError) return fail(e.message, e.status);
  if (e instanceof ForbiddenError) return fail(e.message, 403);
  const msg = (e as Error).message ?? "Unknown error";
  if (/not found/i.test(msg)) return fail(msg, 404);
  if (/^Refused|not awaiting|Invalid status/i.test(msg)) return fail(msg, 409);
  console.error("[api]", e);
  return fail(msg, 500);
}

/**
 * Wraps an API handler: requires a logged-in session and runs the handler inside that company's
 * workspace (its own database). Validation errors become 400s, everything else a logged 500.
 */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response> | Response) {
  return async (...args: A) => {
    const req = args[0];
    try {
      return await withSnapshot("auth", async () => {
        const account = req instanceof Request ? accountFromRequest(req) : null;
        if (!account) return fail("Please log in to continue.", 401);
        return runAsTenant(account.companyId, () =>
          withSnapshot("workspace:" + account.companyId, () => fn(...args)), account.role);
      });
    } catch (e) {
      return toResponse(e);
    }
  };
}

/** Same error handling, no login required (health check, login and registration). */
export function handlePublic<A extends unknown[]>(fn: (...args: A) => Promise<Response> | Response) {
  return async (...args: A) => {
    try {
      return await withSnapshot("auth", () => fn(...args));
    } catch (e) {
      return toResponse(e);
    }
  };
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ZodError([{ code: "custom", path: ["body"], message: "Request body must be valid JSON", input: undefined }]);
  }
}

export const idParam = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ZodError([{ code: "custom", path: ["id"], message: "id must be a positive integer", input: v }]);
  return n;
};
