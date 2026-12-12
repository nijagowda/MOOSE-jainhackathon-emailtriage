import { NextResponse } from "next/server";
import { ZodError } from "zod";

/** Uniform API envelope: { ok: true, data } | { ok: false, error, details? } */
export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

export function fail(error: string, status = 400, details?: unknown) {
  return NextResponse.json({ ok: false, error, details }, { status });
}

/** Wraps a handler so validation errors become 400s and everything else a logged 500 — never swallowed. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response> | Response) {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof ZodError) return fail("Validation failed", 400, e.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
      const msg = (e as Error).message ?? "Unknown error";
      if (/not found/i.test(msg)) return fail(msg, 404);
      if (/^Refused|not awaiting|Invalid status/i.test(msg)) return fail(msg, 409);
      console.error("[api]", e);
      return fail(msg, 500);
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
