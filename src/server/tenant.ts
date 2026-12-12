import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Which company (workspace) the current request belongs to. Each company has its own SQLite file,
 * so isolation is structural: a query can only ever see the database of the company it runs for.
 * Code running outside a request (tests, eval scripts) has no tenant and uses the default database.
 */
const store = new AsyncLocalStorage<{ companyId: string }>();

export const DEMO_COMPANY_ID = "demo";

export function runAsTenant<T>(companyId: string, fn: () => T): T {
  if (!/^[a-z0-9_]{1,40}$/.test(companyId)) throw new Error("Invalid company id");
  return store.run({ companyId }, fn);
}

export function currentCompanyId(): string | null {
  return store.getStore()?.companyId ?? null;
}

/** Wraps fn so it runs for the current company even when called later (e.g. from after()). */
export function bindTenant<T>(fn: () => T): () => T {
  const id = currentCompanyId();
  return id ? () => runAsTenant(id, fn) : fn;
}
