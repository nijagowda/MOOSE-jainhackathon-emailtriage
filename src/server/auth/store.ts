import Database from "better-sqlite3";
import { snapshotDb } from "../turso";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DEMO_COMPANY_ID } from "../tenant";
import type { TeamRole } from "../tenant";

/**
 * Accounts live in their own small database, separate from every company's workspace data:
 * companies, users (one admin per company at registration) and login sessions.
 * Passwords are hashed with scrypt + a per-user salt; session tokens are stored only as SHA-256 hashes.
 */

export interface Account {
  userId: number;
  userName: string;
  email: string;
  companyId: string;
  companyName: string;
  isDemo: boolean;
  /** Team this login session is working as (switchable in the sidebar). */
  role: TeamRole;
  /** When Operations access ends (ms). Null for Support, and for the demo, where switching is free. */
  opsUntil?: number | null;
}

/** How long Operations access lasts after the password is re-entered. */
export const OPS_ACCESS_MS = 30 * 60_000;

const SESSION_DAYS = 7;
export const SESSION_MAX_AGE_S = SESSION_DAYS * 24 * 3600;

type Holder = { db: Database.Database | null; path: string | null; schema?: number };
/** Bump when a column is added below, so a connection kept across dev reloads is upgraded too. */
const SCHEMA = 2;
const g = globalThis as unknown as { __authDb?: Holder };
g.__authDb ??= { db: null, path: null };

function authPath() {
  if (process.env.AUTH_DATABASE_PATH) return process.env.AUTH_DATABASE_PATH;
  if (process.env.DATABASE_PATH === ":memory:") return ":memory:";
  if (process.env.VERCEL) return "/tmp/resolveiq-auth.db";
  return path.join(process.cwd(), "data", "auth.db");
}

const initialized = new WeakSet<Database.Database>();
function db(): Database.Database {
  const remote = snapshotDb("auth");
  if (remote) {
    if (!initialized.has(remote)) {
      initialize(remote, { db: remote, path: null });
      initialized.add(remote);
    }
    return remote;
  }
  const h = g.__authDb!;
  const file = authPath();
  if (h.db && h.path === file) {
    if (h.schema !== SCHEMA) upgrade(h.db, h);
    return h.db;
  }
  h.db?.close();
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const d = new Database(file);
  d.pragma("journal_mode = WAL");
  d.pragma("foreign_keys = ON");
  initialize(d, h);
  h.db = d;
  h.path = file;
  return d;
}

function initialize(d: Database.Database, h: Holder) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS companies (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      role TEXT NOT NULL DEFAULT 'admin',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL,
      scope TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      last_used_at INTEGER,
      calls INTEGER NOT NULL DEFAULT 0,
      revoked_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS api_keys_company ON api_keys(company_id);
  `);
  upgrade(d, h);
}

function upgrade(d: Database.Database, h: Holder) {
  const cols = d.prepare("PRAGMA table_info(sessions)").all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === "role")) d.exec("ALTER TABLE sessions ADD COLUMN role TEXT NOT NULL DEFAULT 'support'");
  if (!cols.some((c) => c.name === "ops_until")) d.exec("ALTER TABLE sessions ADD COLUMN ops_until INTEGER");
  h.schema = SCHEMA;
}

/** For tests. */
export function closeAuthDb() {
  g.__authDb!.db?.close();
  g.__authDb!.db = null;
  g.__authDb!.path = null;
}

// ---------- passwords ----------

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export function verifyPassword(password: string, stored: string | null): boolean {
  if (!stored) return false;
  const [algo, saltB64, hashB64] = stored.split("$");
  if (algo !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64url");
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, "base64url"), expected.length, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return crypto.timingSafeEqual(actual, expected);
}

// A valid hash of a random password: lets a login for an unknown email take as long as a real check.
const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString("hex"));

// ---------- companies & users ----------

export class AuthError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const normEmail = (e: string) => e.trim().toLowerCase();

export function registerCompany(input: { companyName: string; name: string; email: string; password: string }): Account {
  const d = db();
  const email = normEmail(input.email);
  if (d.prepare("SELECT 1 FROM users WHERE email = ?").get(email)) {
    throw new AuthError("An account with this email already exists. Log in instead.", 409);
  }
  const companyId = `c_${crypto.randomBytes(8).toString("hex")}`;
  const now = Date.now();
  const userId = d.transaction(() => {
    d.prepare("INSERT INTO companies (id, name, created_at) VALUES (?, ?, ?)").run(companyId, input.companyName.trim(), now);
    const r = d.prepare("INSERT INTO users (company_id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'admin', ?)").run(companyId, input.name.trim(), email, hashPassword(input.password), now);
    return Number(r.lastInsertRowid);
  })();
  return { userId, userName: input.name.trim(), email, companyId, companyName: input.companyName.trim(), isDemo: false, role: "support" };
}

export function checkLogin(emailRaw: string, password: string): Account | null {
  const row = db()
    .prepare("SELECT u.id, u.name, u.email, u.password_hash, c.id AS company_id, c.name AS company_name FROM users u JOIN companies c ON c.id = u.company_id WHERE u.email = ?")
    .get(normEmail(emailRaw)) as { id: number; name: string; email: string; password_hash: string | null; company_id: string; company_name: string } | undefined;
  const okPw = verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !okPw) return null;
  return { userId: row.id, userName: row.name, email: row.email, companyId: row.company_id, companyName: row.company_name, isDemo: row.company_id === DEMO_COMPANY_ID, role: "support" };
}

/** The shared demo workspace and its (password-less) user, created on first use. */
export function demoAccount(): Account {
  const d = db();
  const now = Date.now();
  d.prepare("INSERT OR IGNORE INTO companies (id, name, created_at) VALUES (?, 'Demo Company', ?)").run(DEMO_COMPANY_ID, now);
  d.prepare("INSERT OR IGNORE INTO users (company_id, name, email, password_hash, role, created_at) VALUES (?, 'Demo agent', 'demo@resolveiq.local', NULL, 'admin', ?)").run(DEMO_COMPANY_ID, now);
  const u = d.prepare("SELECT id FROM users WHERE email = 'demo@resolveiq.local'").get() as { id: number };
  return { userId: u.id, userName: "Demo agent", email: "demo@resolveiq.local", companyId: DEMO_COMPANY_ID, companyName: "Demo Company", isDemo: true, role: "support" };
}

// ---------- sessions ----------

const tokenHash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export function createSession(userId: number): string {
  const d = db();
  const now = Date.now();
  d.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
  const token = crypto.randomBytes(32).toString("base64url");
  d.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(tokenHash(token), userId, now + SESSION_MAX_AGE_S * 1000, now);
  return token;
}

export function accountForSession(token: string | undefined | null): Account | null {
  if (!token || token.length > 200) return null;
  const row = db()
    .prepare(
      `SELECT u.id, u.name, u.email, c.id AS company_id, c.name AS company_name, s.expires_at, s.role, s.ops_until
       FROM sessions s JOIN users u ON u.id = s.user_id JOIN companies c ON c.id = u.company_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash(token)) as { id: number; name: string; email: string; company_id: string; company_name: string; expires_at: number; role: string; ops_until: number | null } | undefined;
  const now = Date.now();
  if (!row || row.expires_at < now) return null;
  const isDemo = row.company_id === DEMO_COMPANY_ID;
  // Operations rights only last while the password check is fresh (the demo has no password, so it stays free).
  const ops = row.role === "operations" && (isDemo || (row.ops_until ?? 0) >= now);
  const role: TeamRole = ops ? "operations" : "support";
  return { userId: row.id, userName: row.name, email: row.email, companyId: row.company_id, companyName: row.company_name, isDemo, role, opsUntil: ops && !isDemo ? row.ops_until : null };
}

export type RoleSwitchResult = { ok: true; opsUntil: number | null } | { ok: false; reason: "no_session" | "password_required" | "wrong_password" };

/**
 * Switches the team this session works as. Stored per login session, so people sharing the demo don't affect each other.
 * Moving to Operations needs the account password again (except in the password-less demo) and lasts OPS_ACCESS_MS.
 * Moving back to Support never needs anything.
 */
export function setSessionRole(token: string | undefined | null, role: TeamRole, password?: string): RoleSwitchResult {
  const account = accountForSession(token);
  if (!token || !account) return { ok: false, reason: "no_session" };
  const d = db();
  const now = Date.now();
  if (role === "support") {
    d.prepare("UPDATE sessions SET role = 'support', ops_until = NULL WHERE token_hash = ?").run(tokenHash(token));
    return { ok: true, opsUntil: null };
  }
  if (account.isDemo) {
    d.prepare("UPDATE sessions SET role = 'operations', ops_until = NULL WHERE token_hash = ?").run(tokenHash(token));
    return { ok: true, opsUntil: null };
  }
  if (!password) return { ok: false, reason: "password_required" };
  const row = d.prepare("SELECT password_hash FROM users WHERE id = ?").get(account.userId) as { password_hash: string | null } | undefined;
  if (!verifyPassword(password, row?.password_hash ?? null)) return { ok: false, reason: "wrong_password" };
  const until = now + OPS_ACCESS_MS;
  d.prepare("UPDATE sessions SET role = 'operations', ops_until = ? WHERE token_hash = ?").run(until, tokenHash(token));
  return { ok: true, opsUntil: until };
}

export function deleteSession(token: string | undefined | null) {
  if (token) db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash(token));
}

// ---------- API keys for AI agents (MCP) ----------

/**
 * A key lets one AI agent (Claude Code, Cursor, ...) work in one company's workspace as one team.
 * "read" keys can only look; "act" keys can also approve, decline, reply and add emails.
 * The key itself is shown once; only its SHA-256 hash is stored.
 */
export const API_KEY_SCOPES = ["read", "act"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export interface ApiKeyInfo {
  id: number;
  name: string;
  prefix: string;
  role: TeamRole;
  scope: ApiKeyScope;
  createdAt: number;
  lastUsedAt: number | null;
  /** seconds since the key was last used (null = never), computed on the server so pages stay pure */
  idleSeconds: number | null;
  calls: number;
}

export interface ApiKeyAuth {
  keyId: number;
  name: string;
  companyId: string;
  role: TeamRole;
  scope: ApiKeyScope;
}

type KeyRow = { id: number; company_id: string; name: string; prefix: string; role: string; scope: string; created_at: number; last_used_at: number | null; calls: number };
const toInfo = (r: KeyRow): ApiKeyInfo => ({
  id: r.id,
  name: r.name,
  prefix: r.prefix,
  role: r.role === "operations" ? "operations" : "support",
  scope: r.scope === "act" ? "act" : "read",
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at,
  idleSeconds: r.last_used_at == null ? null : Math.max(0, Math.round((Date.now() - r.last_used_at) / 1000)),
  calls: r.calls,
});

export function createApiKey(companyId: string, userId: number | null, input: { name: string; role: TeamRole; scope: ApiKeyScope }): { key: string; info: ApiKeyInfo } {
  const d = db();
  const active = d.prepare("SELECT COUNT(*) AS n FROM api_keys WHERE company_id = ? AND revoked_at IS NULL").get(companyId) as { n: number };
  if (active.n >= 20) throw new AuthError("This workspace already has 20 active keys. Revoke one first.", 409);
  const key = `riq_${crypto.randomBytes(32).toString("base64url")}`;
  const prefix = key.slice(0, 10);
  const nowMs = Date.now();
  const r = d
    .prepare("INSERT INTO api_keys (company_id, name, prefix, key_hash, role, scope, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(companyId, input.name.trim(), prefix, tokenHash(key), input.role, input.scope, userId, nowMs);
  const row = d.prepare("SELECT * FROM api_keys WHERE id = ?").get(Number(r.lastInsertRowid)) as KeyRow;
  return { key, info: toInfo(row) };
}

export function listApiKeys(companyId: string): ApiKeyInfo[] {
  return (db().prepare("SELECT * FROM api_keys WHERE company_id = ? AND revoked_at IS NULL ORDER BY created_at DESC, id DESC").all(companyId) as KeyRow[]).map(toInfo);
}

export function revokeApiKey(companyId: string, id: number): boolean {
  return db().prepare("UPDATE api_keys SET revoked_at = ? WHERE id = ? AND company_id = ? AND revoked_at IS NULL").run(Date.now(), id, companyId).changes > 0;
}

/** Checks a bearer key and records its use. Returns null for unknown or revoked keys. */
export function authenticateApiKey(key: string | null | undefined): ApiKeyAuth | null {
  if (!key || !key.startsWith("riq_") || key.length > 200) return null;
  const d = db();
  const row = d.prepare("SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL").get(tokenHash(key)) as KeyRow | undefined;
  if (!row) return null;
  d.prepare("UPDATE api_keys SET last_used_at = ?, calls = calls + 1 WHERE id = ?").run(Date.now(), row.id);
  const info = toInfo(row);
  return { keyId: row.id, name: row.name, companyId: row.company_id, role: info.role, scope: info.scope };
}

/** Most recent use of any key in this workspace (Mission Control shows "agent connected"). */
export function lastAgentActivity(companyId: string): { name: string; at: number; live: boolean } | null {
  const row = db().prepare("SELECT name, last_used_at FROM api_keys WHERE company_id = ? AND revoked_at IS NULL AND last_used_at IS NOT NULL ORDER BY last_used_at DESC LIMIT 1").get(companyId) as { name: string; last_used_at: number } | undefined;
  return row ? { name: row.name, at: row.last_used_at, live: Date.now() - row.last_used_at < 10 * 60_000 } : null;
}
