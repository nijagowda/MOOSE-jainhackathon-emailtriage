import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { settings } from "../db/schema";
import { LIVE_SET } from "../data/live-set";
import { now } from "./clock";
import { ingestEmails } from "./ingest";
import { resetData } from "./sample";

/**
 * Live inbox simulation. The browser asks for the next email every few seconds while the stream is on,
 * which also works on serverless hosts where a background timer would not survive.
 * In production this is where a mailbox webhook (Gmail push, IMAP IDLE, SES inbound) would call ingestEmails.
 */
const KEY = "stream";
type State = { cursor: number };

function read(): State {
  const row = getDb().select().from(settings).where(eq(settings.key, KEY)).get();
  const v = row?.value as Partial<State> | undefined;
  return { cursor: Math.min(Math.max(0, Number(v?.cursor) || 0), LIVE_SET.length) };
}
function write(s: State) {
  getDb().insert(settings).values({ key: KEY, value: s }).onConflictDoUpdate({ target: settings.key, set: { value: s } }).run();
}

export const streamStatus = () => ({ cursor: read().cursor, total: LIVE_SET.length });

/** Delivers the next scripted email as if it had just arrived. */
export function streamTick() {
  const s = read();
  if (s.cursor >= LIVE_SET.length) return { ...streamStatus(), accepted: 0, duplicate: false, done: true, subject: null as string | null };
  const next = LIVE_SET[s.cursor];
  const summary = ingestEmails([{ ...next, received_at: new Date(now()).toISOString() }], "sample");
  write({ cursor: s.cursor + 1 });
  return { ...streamStatus(), accepted: summary.accepted, duplicate: summary.accepted === 0, done: s.cursor + 1 >= LIVE_SET.length, subject: next.subject };
}

/** Clears the workspace and rewinds the stream so the demo can be played again from the start. */
export function streamRestart() {
  resetData();
  write({ cursor: 0 });
  return streamStatus();
}
