import { eq } from "drizzle-orm";
import { z } from "zod";
import Papa from "papaparse";
import { getDb } from "../db/client";
import { customers, duplicateSuppressions, emails, type IngestSource } from "../db/schema";
import { contentHash, normalizeAddress, normalizeSubject } from "./normalize";
import { now } from "./clock";
import { htmlToText, looksLikeHtml } from "./html";

/** Validated shape of one inbound email, whatever channel it came from. */
export const EmailInput = z.object({
  message_id: z.string().trim().min(1).max(300).nullish(),
  from_name: z.string().trim().max(200).nullish(),
  from_email: z.email("from_email must be a valid email address").max(320),
  subject: z.string().trim().max(500).default(""),
  body: z.string().trim().min(1, "body is required (an HTML email needs some readable text)").max(50_000, "body is too long (max 50,000 chars)"),
  body_html: z.string().max(1_000_000, "HTML body is too large (max 1 MB)").nullish(),
  received_at: z.union([z.string(), z.number()]).nullish(),
  in_reply_to: z.string().trim().max(1000).nullish(),
  references: z.string().trim().max(4000).nullish(),
});
export type EmailInput = z.infer<typeof EmailInput>;

const ALIASES: Record<string, keyof EmailInput> = {
  message_id: "message_id",
  messageid: "message_id",
  "message-id": "message_id",
  id: "message_id",
  from_name: "from_name",
  sender_name: "from_name",
  name: "from_name",
  from_email: "from_email",
  sender_email: "from_email",
  sender: "from_email",
  email: "from_email",
  from: "from_email",
  subject: "subject",
  body: "body",
  content: "body",
  html: "body_html",
  body_html: "body_html",
  html_body: "body_html",
  bodyhtml: "body_html",
  htmlbody: "body_html",
  text: "body",
  message: "body",
  received_at: "received_at",
  receivedat: "received_at",
  timestamp: "received_at",
  date: "received_at",
  received: "received_at",
  in_reply_to: "in_reply_to",
  "in-reply-to": "in_reply_to",
  inreplyto: "in_reply_to",
  references: "references",
};

/** "Jane Doe <jane@x.com>" → { name, email } */
export function parseAddress(v: string): { name: string | null; email: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(v);
  if (m) return { name: m[1].trim() || null, email: m[2].trim() };
  return { name: null, email: v.trim() };
}

/** Raw HTML is far larger than its text: allow up to 1 MB before conversion (text limit still applies after). */
const MAX_HTML = 1_000_000;

/**
 * HTML emails: converts the HTML to clean text for `body` and keeps the original in `body_html`.
 * If a plain-text part was sent as well (multipart email: `body` text + `html`), the text part is used as is.
 */
export function prepareHtml(rec: Record<string, unknown>): { hiddenText: string | null; format: "text" | "html" } {
  const body = typeof rec.body === "string" ? rec.body : null;
  if (body && body.length <= MAX_HTML && looksLikeHtml(body)) rec.body_html ??= body;
  const html = typeof rec.body_html === "string" ? rec.body_html : null;
  if (!html || html.length > MAX_HTML) return { hiddenText: null, format: "text" };
  const conv = htmlToText(html);
  if (!body || body === html) rec.body = conv.text;
  return { hiddenText: conv.hiddenText, format: "html" };
}

/** Maps loosely-named fields (CSV headers, JSON keys) onto EmailInput keys. */
export function normalizeRecord(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    const key = ALIASES[k.trim().toLowerCase().replace(/\s+/g, "_")];
    if (!key || v == null || v === "") continue;
    if (out[key] != null) continue;
    out[key] = typeof v === "string" ? v : typeof v === "number" ? v : String(v);
  }
  if (typeof out.from_email === "string" && out.from_email.includes("<")) {
    const a = parseAddress(out.from_email);
    out.from_email = a.email;
    if (!out.from_name && a.name) out.from_name = a.name;
  }
  return out;
}

/** Parses a raw pasted email ("From: … / Subject: … / blank line / body"). Headers are optional. */
export function parseRawEmail(raw: string): Record<string, unknown> {
  const text = raw.replace(/\r\n/g, "\n").trim();
  const lines = text.split("\n");
  const headers: Record<string, string> = {};
  let i = 0;
  for (; i < lines.length; i++) {
    const m = /^([A-Za-z][A-Za-z-]{1,30}):\s*(.*)$/.exec(lines[i]);
    if (!m) break;
    headers[m[1].toLowerCase()] = m[2];
  }
  const hasHeaders = Object.keys(headers).some((h) => ["from", "subject", "date", "message-id"].includes(h));
  const body = (hasHeaders ? lines.slice(i) : lines).join("\n").trim();
  const rec: Record<string, unknown> = { body };
  if (hasHeaders) {
    if (headers.from) {
      const a = parseAddress(headers.from);
      rec.from_email = a.email;
      if (a.name) rec.from_name = a.name;
    }
    if (headers.subject) rec.subject = headers.subject;
    if (headers.date) rec.received_at = headers.date;
    if (headers["message-id"]) rec.message_id = headers["message-id"].replace(/[<>]/g, "");
    if (headers["in-reply-to"]) rec.in_reply_to = headers["in-reply-to"];
    if (headers.references) rec.references = headers.references;
  }
  return rec;
}

export function parseCsv(text: string): { records: Record<string, unknown>[]; errors: string[] } {
  const res = Papa.parse<Record<string, unknown>>(text, { header: true, skipEmptyLines: "greedy", transformHeader: (h) => h.trim() });
  const errors = res.errors.slice(0, 20).map((e) => `Row ${(e.row ?? 0) + 2}: ${e.message}`);
  if (!res.meta.fields?.length) errors.unshift("CSV has no header row");
  return { records: res.data, errors };
}

export function parseJsonUpload(text: string): { records: Record<string, unknown>[]; errors: string[] } {
  try {
    const data = JSON.parse(text);
    const arr = Array.isArray(data) ? data : Array.isArray(data?.emails) ? data.emails : null;
    if (!arr) return { records: [], errors: ["JSON must be an array of emails or {\"emails\": [...]}"] };
    return { records: arr.filter((x: unknown) => x && typeof x === "object"), errors: [] };
  } catch (e) {
    return { records: [], errors: [`Invalid JSON: ${(e as Error).message}`] };
  }
}

export interface IngestSummary {
  received: number;
  accepted: number;
  duplicates: Array<{ index: number; matchedOn: "message_id" | "content_hash"; originalEmailId: number; subject: string }>;
  invalid: Array<{ index: number; errors: string[] }>;
  emailIds: number[];
}

function parseTimestamp(v: string | number | null | undefined, fallback: number): number | string {
  if (v == null || v === "") return fallback;
  const n = typeof v === "number" ? v : /^\d{10,13}$/.test(v.trim()) ? Number(v) : Date.parse(v);
  if (!Number.isFinite(n)) return `received_at "${v}" is not a valid date`;
  return n < 1e12 ? n * 1000 : n;
}

/**
 * Validates and stores emails as "pending" (nothing is lost if AI is down later).
 * Exact duplicates (same Message-ID, or same sender+subject+body hash) are suppressed and logged.
 * Unique constraints in SQLite make this safe even if the same file is uploaded twice concurrently.
 */
export function ingestEmails(records: Record<string, unknown>[], source: IngestSource): IngestSummary {
  const db = getDb();
  const t = now();
  const summary: IngestSummary = { received: records.length, accepted: 0, duplicates: [], invalid: [], emailIds: [] };

  records.forEach((raw, index) => {
    const rec = normalizeRecord(raw);
    const html = prepareHtml(rec);
    const parsed = EmailInput.safeParse(rec);
    if (!parsed.success) {
      summary.invalid.push({ index, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "record"}: ${i.message}`) });
      return;
    }
    const e = parsed.data;
    const receivedAt = parseTimestamp(e.received_at, t);
    if (typeof receivedAt === "string") {
      summary.invalid.push({ index, errors: [receivedAt] });
      return;
    }
    const fromEmail = normalizeAddress(e.from_email);
    const hash = contentHash(fromEmail, e.subject, e.body);
    const messageId = e.message_id ? e.message_id.replace(/[<>]/g, "") : null;

    const findDup = () => {
      if (messageId) {
        const m = db.select({ id: emails.id }).from(emails).where(eq(emails.messageId, messageId)).get();
        if (m) return { id: m.id, on: "message_id" as const };
      }
      const h = db.select({ id: emails.id }).from(emails).where(eq(emails.contentHash, hash)).get();
      return h ? { id: h.id, on: "content_hash" as const } : null;
    };
    const recordDup = (d: { id: number; on: "message_id" | "content_hash" }) => {
      db.insert(duplicateSuppressions).values({ originalEmailId: d.id, matchedOn: d.on, attemptedMessageId: messageId, source, attemptedAt: new Date(t) }).run();
      summary.duplicates.push({ index, matchedOn: d.on, originalEmailId: d.id, subject: e.subject });
    };

    const dup = findDup();
    if (dup) return recordDup(dup);

    try {
      const id = db.transaction((tx) => {
        let cust = tx.select().from(customers).where(eq(customers.email, fromEmail)).get();
        if (!cust) cust = tx.insert(customers).values({ email: fromEmail, name: e.from_name ?? null, createdAt: new Date(t) }).returning().get();
        else if (!cust.name && e.from_name) tx.update(customers).set({ name: e.from_name }).where(eq(customers.id, cust.id)).run();
        const row = tx
          .insert(emails)
          .values({
            messageId,
            contentHash: hash,
            customerId: cust.id,
            fromName: e.from_name ?? null,
            fromEmail,
            subject: e.subject,
            normalizedSubject: normalizeSubject(e.subject),
            body: e.body,
            bodyFormat: html.format,
            bodyHtml: html.format === "html" ? (e.body_html ?? null) : null,
            hiddenText: html.hiddenText,
            inReplyTo: e.in_reply_to ?? null,
            references: e.references ?? null,
            receivedAt: new Date(receivedAt),
            source,
            status: "pending",
            createdAt: new Date(t),
          })
          .returning({ id: emails.id })
          .get();
        return row.id;
      });
      summary.accepted++;
      summary.emailIds.push(id);
    } catch (err) {
      // Lost a race with a concurrent identical insert: the unique constraint caught it.
      if (/UNIQUE constraint failed/i.test((err as Error).message)) {
        const d = findDup();
        if (d) return recordDup(d);
      }
      summary.invalid.push({ index, errors: [(err as Error).message] });
    }
  });
  return summary;
}
