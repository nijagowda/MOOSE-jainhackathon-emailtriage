import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DEMO_COMPANY_ID } from "../tenant";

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
}

const SESSION_DAYS = 7;
export const SESSION_MAX_AGE_S = SESSION_DAYS * 24 * 3600;

type Holder = { db: Database.Database | null; path: string | null };
const g = globalThis as unknown as { __authDb?: Holder };
g.__authDb ??= { db: null, path: null };

function authPath() {
  if (process.env.AUTH_DATABASE_PATH) return process.env.AUTH_DATABASE_PATH;
  if (process.env.DATABASE_PATH === ":memory:") return ":memory:";
  if (process.env.VERCEL) return "/tmp/resolveiq-auth.db";
  return path.join(process.cwd(), "data", "auth.db");
}

function db(): Database.Database {
  const h = g.__authDb!;
  const file = authPath();
  if (h.db && h.path === file) return h.db;
  h.db?.close();
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const d = new Database(file);
  d.pragma("journal_mode = WAL");
  d.pragma("foreign_keys = ON");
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
  `);
  h.db = d;
  h.path = file;
  return d;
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
  return { userId, userName: input.name.trim(), email, companyId, companyName: input.companyName.trim(), isDemo: false };
}

export function checkLogin(emailRaw: string, password: string): Account | null {
  const row = db()
    .prepare("SELECT u.id, u.name, u.email, u.password_hash, c.id AS company_id, c.name AS company_name FROM users u JOIN companies c ON c.id = u.company_id WHERE u.email = ?")
    .get(normEmail(emailRaw)) as { id: number; name: string; email: string; password_hash: string | null; company_id: string; company_name: string } | undefined;
  const okPw = verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !okPw) return null;
  return { userId: row.id, userName: row.name, email: row.email, companyId: row.company_id, companyName: row.company_name, isDemo: row.company_id === DEMO_COMPANY_ID };
}

/** The shared demo workspace and its (password-less) user, created on first use. */
export function demoAccount(): Account {
  const d = db();
  const now = Date.now();
  d.prepare("INSERT OR IGNORE INTO companies (id, name, created_at) VALUES (?, 'Demo Company', ?)").run(DEMO_COMPANY_ID, now);
  d.prepare("INSERT OR IGNORE INTO users (company_id, name, email, password_hash, role, created_at) VALUES (?, 'Demo agent', 'demo@resolveiq.local', NULL, 'admin', ?)").run(DEMO_COMPANY_ID, now);
  const u = d.prepare("SELECT id FROM users WHERE email = 'demo@resolveiq.local'").get() as { id: number };
  return { userId: u.id, userName: "Demo agent", email: "demo@resolveiq.local", companyId: DEMO_COMPANY_ID, companyName: "Demo Company", isDemo: true };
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
      `SELECT u.id, u.name, u.email, c.id AS company_id, c.name AS company_name, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id JOIN companies c ON c.id = u.company_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash(token)) as { id: number; name: string; email: string; company_id: string; company_name: string; expires_at: number } | undefined;
  if (!row || row.expires_at < Date.now()) return null;
  return { userId: row.id, userName: row.name, email: row.email, companyId: row.company_id, companyName: row.company_name, isDemo: row.company_id === DEMO_COMPANY_ID };
}

export function deleteSession(token: string | undefined | null) {
  if (token) db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash(token));
}
