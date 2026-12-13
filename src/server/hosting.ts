/**
 * True on a serverless host (Vercel) without a configured database path: the SQLite files then live in /tmp,
 * which is cleared when the server instance is recycled and is not shared between instances.
 * Used to tell visitors honestly that a hosted copy keeps data only temporarily.
 */
export function storageIsTemporary() {
  return Boolean(process.env.VERCEL) && !process.env.DATABASE_PATH && !process.env.TURSO_DATABASE_URL;
}
