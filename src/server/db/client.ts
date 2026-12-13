import Database from "better-sqlite3";
import { snapshotDb } from "../turso";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";
import { seedDefaults } from "./seed-defaults";
import { DEMO_COMPANY_ID, currentCompanyId } from "../tenant";

export type DB = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

type Holder = { dbs: Map<string, { db: DB; path: string }> };
const g = globalThis as unknown as { __resolveiqDbs?: Holder };
g.__resolveiqDbs ??= { dbs: new Map() };

function defaultPath() {
  if (process.env.DATABASE_PATH) return process.env.DATABASE_PATH;
  // Serverless hosts (Vercel) only allow writes under /tmp. Data there is temporary: it is lost when the
  // instance is recycled, and separate instances do not share it. Fine for a demo, not for production.
  if (process.env.VERCEL) return "/tmp/resolveiq.db";
  return path.join(process.cwd(), "data", "triage.db");
}

/** The demo workspace (and code outside a request) uses the default file; each company gets its own. */
function resolvePath(companyId: string | null) {
  const base = defaultPath();
  if (!companyId || companyId === DEMO_COMPANY_ID) return base;
  if (base === ":memory:") return ":memory:";
  return path.join(path.dirname(base), "tenants", `${companyId}.db`);
}

/** Opens (once) the database of the current company, runs migrations and seeds defaults. */
const remoteHandles = new WeakMap<Database.Database, DB>();
export function getDb(): DB {
  const companyId = currentCompanyId();
  const remote = snapshotDb("workspace:" + companyId);
  if (remote) {
    const existing = remoteHandles.get(remote);
    if (existing) return existing;
    const db = drizzle(remote, { schema }) as DB;
    migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    seedDefaults(db);
    remoteHandles.set(remote, db);
    return db;
  }
  const key = companyId && companyId !== DEMO_COMPANY_ID ? companyId : "_default";
  const file = resolvePath(companyId);
  const cached = g.__resolveiqDbs!.dbs.get(key);
  if (cached && cached.path === file) return cached.db;
  if (cached) cached.db.$client.close();

  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle(sqlite, { schema }) as DB;
  migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  seedDefaults(db);
  // Emails left mid-processing by a crash/restart go back to the queue so nothing is lost.
  sqlite.prepare("UPDATE emails SET status = 'pending' WHERE status = 'processing'").run();

  g.__resolveiqDbs!.dbs.set(key, { db, path: file });
  return db;
}

/** For tests: drop every cached connection so the next getDb() opens a fresh database. */
export function closeDb() {
  for (const { db } of g.__resolveiqDbs!.dbs.values()) db.$client.close();
  g.__resolveiqDbs!.dbs.clear();
}
