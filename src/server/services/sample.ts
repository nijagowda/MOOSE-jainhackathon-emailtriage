import { getDb } from "../db/client";
import { DEV_SET } from "../data/dev-set";
import { HTML_SAMPLES } from "../data/html-samples";
import type { LabeledEmail } from "../data/types";
import { now } from "./clock";
import { ingestEmails } from "./ingest";
import { setClockOffset } from "./settings";

/** Converts labeled dataset rows to plain inbound emails (labels are never shown to the pipeline). */
export function toInbound(set: LabeledEmail[], nowMs: number) {
  return set.map((m) => ({
    message_id: m.message_id,
    from_name: m.from_name,
    from_email: m.from_email,
    subject: m.subject,
    body: m.body,
    received_at: new Date(nowMs - m.minutes_ago * 60_000).toISOString(),
    in_reply_to: m.in_reply_to ?? null,
  }));
}

export function loadSampleInbox() {
  const t = now();
  const html = HTML_SAMPLES.map((m) => ({ ...m, received_at: new Date(t - m.minutes_ago * 60_000).toISOString() }));
  return ingestEmails([...toInbound(DEV_SET, t), ...html], "sample");
}

/** Wipes all operational data (keeps SLA policies and settings) and resets the demo clock. */
export function resetData() {
  const db = getDb();
  db.$client.exec(`
    DELETE FROM outbox_messages; DELETE FROM autopilot_actions; DELETE FROM orders; DELETE FROM ops_updates; DELETE FROM activity_logs; DELETE FROM reply_drafts; DELETE FROM thread_matches; DELETE FROM embeddings;
    DELETE FROM email_identifiers; DELETE FROM email_analyses; DELETE FROM duplicate_suppressions;
    UPDATE emails SET ticket_id = NULL; DELETE FROM tickets; DELETE FROM emails; DELETE FROM incidents; DELETE FROM customers;
  `);
  setClockOffset(0);
}
