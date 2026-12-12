import { closeDb, getDb } from "@/server/db/client";
import { ingestEmails } from "@/server/services/ingest";
import { kickProcessing } from "@/server/services/pipeline";
import * as s from "@/server/db/schema";
import { eq } from "drizzle-orm";
import { updateSettings } from "@/server/services/settings";
import { DEFAULT_SETTINGS } from "@/server/services/settings-defaults";

/** Fresh in-memory database per test. AI providers are off unless a test sets keys + mocks fetch. */
export function freshDb() {
  closeDb();
  process.env.DATABASE_PATH = ":memory:";
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;
  const db = getDb();
  // Existing tests describe triage on its own; autopilot has its own test file and switches itself on there.
  updateSettings({ autopilot: { ...DEFAULT_SETTINGS.autopilot, enabled: false } });
  return db;
}

const H = 3_600_000;
export const ago = (hours: number) => new Date(Date.now() - hours * H).toISOString();

export async function ingestAndProcess(records: Record<string, unknown>[]) {
  const summary = ingestEmails(records, "json");
  await kickProcessing();
  return summary;
}

export function emailBySubject(subject: string) {
  return getDb().select().from(s.emails).where(eq(s.emails.subject, subject)).get()!;
}

export function ticketOf(subject: string) {
  const e = emailBySubject(subject);
  return e.ticketId ? getDb().select().from(s.tickets).where(eq(s.tickets.id, e.ticketId)).get()! : null;
}
