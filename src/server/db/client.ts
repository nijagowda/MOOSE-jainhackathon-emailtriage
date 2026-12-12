import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";
import { seedDefaults } from "./seed-defaults";

export type DB = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

type Holder = { db: DB | null; path: string | null };
const g = globalThis as unknown as { __triageDb?: Holder };
g.__triageDb ??= { db: null, path: null };

function resolvePath() {
  if (process.env.DATABASE_PATH) return process.env.DATABASE_PATH;
  // Serverless hosts (Vercel) only allow writes under /tmp. Data there is temporary: it is lost when the
  // instance is recycled, and separate instances do not share it. Fine for a demo, not for production.
  if (process.env.VERCEL) return "/tmp/resolveiq.db";
  return path.join(process.cwd(), "data", "triage.db");
}

/** Lazily opens the SQLite database, runs migrations and seeds defaults. Survives Next.js hot reloads. */
export function getDb(): DB {
  const holder = g.__triageDb!;
  const file = resolvePath();
  if (holder.db && holder.path === file) return holder.db;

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

  holder.db = db;
  holder.path = file;
  return db;
}

/** For tests: drop the cached connection so the next getDb() opens a fresh database. */
export function closeDb() {
  const holder = g.__triageDb!;
  holder.db?.$client.close();
  holder.db = null;
  holder.path = null;
}
