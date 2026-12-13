import { AsyncLocalStorage } from "node:async_hooks";
import { gzipSync, gunzipSync } from "node:zlib";
import Database from "better-sqlite3";
import { createClient, type Client } from "@libsql/client/web";

// A small demo workspace fits in one compressed row. Each request gets its own
// SQLite connection. A stale writer must never replace a newer workspace.
interface Snapshot {
  key: string;
  sqlite: Database.Database;
}
const snapshots = new AsyncLocalStorage<Snapshot[]>();
let ready: Promise<Client> | undefined;

export function tursoEnabled() {
  return Boolean(process.env.TURSO_DATABASE_URL || process.env.TURSO_AUTH_TOKEN);
}

async function connect() {
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  if (!url || !authToken) throw new Error("Incomplete Turso configuration");
  const client = createClient({ url, authToken });
  await client.execute(`CREATE TABLE IF NOT EXISTS resolveiq_snapshots (
    name TEXT PRIMARY KEY, version INTEGER NOT NULL, payload BLOB NOT NULL
  )`);
  return client;
}

export function snapshotDb(key: string) {
  if (!tursoEnabled()) return null;
  const handle = snapshots.getStore()?.find(s => s.key === key);
  if (!handle) throw new Error("Database accessed outside its request");
  return handle.sqlite;
}

export class WriteConflict extends Error {}

export async function withSnapshot<T>(key: string, fn: () => T | Promise<T>): Promise<T> {
  if (!tursoEnabled()) return fn();
  ready ??= connect().catch(error => {
    ready = undefined;
    throw error;
  });
  const client = await ready;
  const { rows } = await client.execute({
    sql: "SELECT version, payload FROM resolveiq_snapshots WHERE name = ?",
    args: [key],
  });
  const row = rows[0];
  const before = row ? gunzipSync(Buffer.from(row.payload as ArrayBuffer)) : undefined;
  const sqlite = new Database(before ? Buffer.from(before) : ":memory:");
  try {
    sqlite.pragma("foreign_keys = ON");
    const result = await snapshots.run([{ key, sqlite }, ...(snapshots.getStore() ?? [])], fn);
    if (result instanceof Response && !result.ok) return result;
    if (sqlite.pragma("page_count", { simple: true }) === 0) return result;
    const data = sqlite.serialize();
    if (before?.equals(data)) return result;
    const payload = gzipSync(data);
    const saved = await client.execute(row ? {
      sql: "UPDATE resolveiq_snapshots SET payload = ?, version = version + 1 WHERE name = ? AND version = ?",
      args: [payload, key, row.version],
    } : {
      sql: "INSERT INTO resolveiq_snapshots(name, version, payload) VALUES (?, 1, ?) ON CONFLICT DO NOTHING",
      args: [key, payload],
    });
    if (!saved.rowsAffected) throw new WriteConflict("Workspace changed. Please retry.");
    return result;
  } finally {
    sqlite.close();
  }
}
