/**
 * Deterministic information extraction. Regex results are always trusted; LLM-provided IDs are only
 * accepted when the exact text appears in the email (see mergeIdentifiers), so IDs are never invented.
 */

export type IdKind = "order" | "account" | "transaction";
export interface ExtractedId {
  kind: IdKind;
  value: string; // canonical
  raw: string; // as written
  source: "regex" | "llm";
}

export interface Extraction {
  ids: ExtractedId[];
  amount: number | null;
  currency: string | null;
}

/** Canonical form: uppercase alphanumerics with the kind prefix removed, so "#48213" == "ORD-48213". */
export function canonicalId(kind: IdKind, raw: string): string {
  let v = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const prefixes: Record<IdKind, RegExp> = {
    order: /^(ORDER|ORD|OD|PO)(?=\w*\d)/,
    account: /^(ACCOUNT|ACCT|ACC|AC|CUST|CID)(?=\w*\d)/,
    transaction: /^(TRANSACTION|TXN|TRX|TX|TRN|REF|PAY)(?=\w*\d)/,
  };
  v = v.replace(prefixes[kind], "");
  return v;
}

const TOKEN = String.raw`([A-Z]{0,6}[-_]?[A-Z0-9]*\d[A-Z0-9\-]{2,})`;

const PATTERNS: Array<{ kind: IdKind; re: RegExp }> = [
  // explicit prefixed forms
  { kind: "order", re: /\b(ORD(?:ER)?[-_#]?\d{3,}[A-Z0-9]*)\b/gi },
  { kind: "account", re: /\b(ACC(?:T)?[-_#]?\d{3,}[A-Z0-9]*)\b/gi },
  { kind: "transaction", re: /\b((?:TXN|TRX)[-_#]?[A-Z0-9]*\d[A-Z0-9]{3,})\b/gi },
  // keyword followed by an id: "order #48213", "order number: A1B2C3", "order no. 55555"
  {
    kind: "order",
    re: new RegExp(String.raw`\border\s*(?:id|number|num|no\.?|#|ref(?:erence)?)?\s*(?:is|was|:|#)?\s*#?\s*` + TOKEN, "gi"),
  },
  {
    kind: "account",
    re: new RegExp(String.raw`\baccount\s*(?:id|number|num|no\.?|#)\s*(?:is|:|#)?\s*#?\s*` + TOKEN, "gi"),
  },
  {
    kind: "transaction",
    re: new RegExp(
      String.raw`\b(?:transaction|payment|txn)\s*(?:id|reference|ref|number|no\.?|#)\s*(?:is|:|#)?\s*#?\s*` + TOKEN,
      "gi",
    ),
  },
];

const CURRENCY_SYMBOLS: Record<string, string> = { $: "USD", "€": "EUR", "£": "GBP", "₹": "INR" };

function parseAmount(s: string): number {
  return Number(s.replace(/,/g, ""));
}

export function extractAmount(text: string): { amount: number | null; currency: string | null } {
  const pre = /(?:(USD|INR|EUR|GBP|Rs\.?)\s?|([$€£₹])\s?)(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/i.exec(text);
  if (pre) {
    const code = pre[1] ? pre[1].toUpperCase().replace(/^RS\.?$/, "INR") : CURRENCY_SYMBOLS[pre[2]];
    return { amount: parseAmount(pre[3]), currency: code };
  }
  const post = /\b(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s?(USD|INR|EUR|GBP|dollars|rupees|euros|pounds)\b/i.exec(text);
  if (post) {
    const map: Record<string, string> = { dollars: "USD", rupees: "INR", euros: "EUR", pounds: "GBP" };
    const c = post[2].toLowerCase();
    return { amount: parseAmount(post[1]), currency: map[c] ?? post[2].toUpperCase() };
  }
  return { amount: null, currency: null };
}

export function extractIdentifiers(text: string): ExtractedId[] {
  const found = new Map<string, ExtractedId>();
  for (const { kind, re } of PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const raw = m[1].replace(/[-_.]+$/, "");
      if (!/\d/.test(raw)) continue;
      const value = canonicalId(kind, raw);
      if (value.length < 3) continue;
      // a 4-digit token right after "order" that is actually a year is not an order id
      if (/^(19|20)\d{2}$/.test(value)) continue;
      const key = `${kind}:${value}`;
      if (!found.has(key)) found.set(key, { kind, value, raw, source: "regex" });
    }
  }
  // A bare "#76490" (4+ digits) in a shop email is an order number, unless it is labelled as something
  // else ("ticket #1234", "invoice #5678") or already captured under another kind.
  const known = new Set([...found.values()].map((f) => f.value));
  const bare = /(^|[^\w&])#(\d{4,})\b/g;
  let b: RegExpExecArray | null;
  while ((b = bare.exec(text))) {
    const before = text.slice(Math.max(0, b.index - 24), b.index + b[1].length).toLowerCase();
    if (/\b(ticket|case|invoice|issue|ref(erence)?|room|flat|house|apt|no)\.?\s*$/.test(before)) continue;
    const value = canonicalId("order", b[2]);
    if (known.has(value) || /^(19|20)\d{2}$/.test(value)) continue;
    found.set(`order:${value}`, { kind: "order", value, raw: `#${b[2]}`, source: "regex" });
    known.add(value);
  }
  return [...found.values()];
}

export function extract(subject: string, body: string): Extraction {
  const text = `${subject}\n${body}`;
  return { ids: extractIdentifiers(text), ...extractAmount(text) };
}

/** Adds LLM-suggested ids only if their raw text appears verbatim in the email (anti-hallucination). */
export function mergeIdentifiers(
  regexIds: ExtractedId[],
  llm: { order_ids: string[]; account_ids: string[]; transaction_ids: string[] },
  sourceText: string,
): ExtractedId[] {
  const out = new Map(regexIds.map((i) => [`${i.kind}:${i.value}`, i]));
  const haystack = sourceText.toUpperCase();
  const add = (kind: IdKind, list: string[]) => {
    for (const raw of list ?? []) {
      const r = String(raw).trim();
      if (!r || !/\d/.test(r) || !haystack.includes(r.toUpperCase())) continue;
      const value = canonicalId(kind, r);
      if (value.length < 3) continue;
      const key = `${kind}:${value}`;
      if (!out.has(key)) out.set(key, { kind, value, raw: r, source: "llm" });
    }
  };
  add("order", llm.order_ids);
  add("account", llm.account_ids);
  add("transaction", llm.transaction_ids);
  return [...out.values()];
}
