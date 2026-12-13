import { AsyncLocalStorage } from "node:async_hooks";
import { withSnapshot, WriteConflict } from "./turso";

/**
 * Which company (workspace) the current request belongs to. Each company has its own SQLite file,
 * so isolation is structural: a query can only ever see the database of the company it runs for.
 * Code running outside a request (tests, eval scripts) has no tenant and uses the default database.
 */
/** Which team the logged-in person is working as. Only Operations may change tickets handed to Operations. */
export const TEAM_ROLES = ["support", "operations"] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

const store = new AsyncLocalStorage<{ companyId: string; role: TeamRole | null; agent: string | null }>();

export const DEMO_COMPANY_ID = "demo";

export function runAsTenant<T>(companyId: string, fn: () => T, role: TeamRole | null = null, agent: string | null = null): T {
  if (!/^[a-z0-9_]{1,40}$/.test(companyId)) throw new Error("Invalid company id");
  return store.run({ companyId, role, agent }, fn);
}

/** Name of the API key when the request comes from an AI agent over MCP; null for people in the UI. */
export function currentAgent(): string | null {
  return store.getStore()?.agent ?? null;
}

/** The team of the person making this request; null for background work and scripts (no restriction). */
export function currentRole(): TeamRole | null {
  return store.getStore()?.role ?? null;
}

export function currentCompanyId(): string | null {
  return store.getStore()?.companyId ?? null;
}

/** A logged-in user tried something their team isn't allowed to do (becomes a 403). */
export class ForbiddenError extends Error {}

/** Throws unless the request is made by the given team. Background work (no team) is always allowed. */
export function requireTeam(team: TeamRole, what: string) {
  const role = currentRole();
  if (role && role !== team) throw new ForbiddenError(`Only the ${team === "operations" ? "Operations" : "Support"} team can ${what}.`);
}

/** Wraps fn so it runs for the current company even when called later (e.g. from after()). */
export function bindTenant(fn: () => Promise<void>): () => Promise<void> {
  const id = currentCompanyId();
  if (!id) return fn;
  return async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await runAsTenant(id, () => withSnapshot("workspace:" + id, fn));
      } catch (error) {
        if (!(error instanceof WriteConflict) || attempt >= 3) throw error;
      }
    }
  };
}
