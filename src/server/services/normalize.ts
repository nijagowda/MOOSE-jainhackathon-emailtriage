import { createHash } from "node:crypto";

export function normalizeAddress(email: string): string {
  return email.trim().toLowerCase();
}

const REPLY_PREFIX = /^\s*((re|fw|fwd|aw|sv|antw)\s*(\[\d+\])?\s*:\s*)+/i;

/** "RE: Fwd: [Ext] Payment failed!!" -> "payment failed" */
export function normalizeSubject(subject: string): string {
  let s = subject ?? "";
  let prev: string;
  do {
    prev = s;
    s = s.replace(REPLY_PREFIX, "").replace(/^\s*\[(ext|external|spam)\]\s*/i, "");
  } while (s !== prev);
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}#\-\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Subject with reply prefixes removed but original casing kept, for ticket titles. */
export function cleanSubject(subject: string): string {
  let s = subject ?? "";
  let prev: string;
  do {
    prev = s;
    s = s.replace(REPLY_PREFIX, "");
  } while (s !== prev);
  return s.replace(/\s+/g, " ").trim();
}

export function hasReplyPrefix(subject: string): boolean {
  return REPLY_PREFIX.test(subject ?? "");
}

/** Removes quoted history and signatures so only the new text of a reply remains. */
export function stripQuoted(body: string): string {
  const text = (body ?? "").replace(/\r\n/g, "\n");
  const cutMarkers = [
    /^On .{3,200}wrote:\s*$/m,
    /^-{2,}\s*Original Message\s*-{2,}/im,
    /^From: .+\n(Sent|Date): /m,
    /^_{5,}$/m,
  ];
  let end = text.length;
  for (const m of cutMarkers) {
    const hit = m.exec(text);
    if (hit && hit.index < end) end = hit.index;
  }
  let out = text.slice(0, end);
  const sig = out.search(/\n-- ?\n/);
  if (sig >= 0) out = out.slice(0, sig);
  out = out
    .split("\n")
    .filter((line) => !line.trimStart().startsWith(">"))
    .join("\n");
  return out.trim();
}

export function normalizeBody(body: string): string {
  return stripQuoted(body)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** SHA-256 over sender + normalized subject + normalized body: identical resends hash identically. */
export function contentHash(fromEmail: string, subject: string, body: string): string {
  return createHash("sha256")
    .update(`${normalizeAddress(fromEmail)}\n${normalizeSubject(subject)}\n${normalizeBody(body)}`)
    .digest("hex");
}

export function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}
