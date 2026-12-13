/**
 * Error codes customers quote ("PAY-17", "E1042", "502 Bad Gateway"). Different customers quoting the same
 * code is the strongest, model-independent sign of one shared incident. Customer/order ids are excluded.
 */
export function errorCodes(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b([A-Z]{1,8})[-_]?(\d{2,5})\b/g)) {
    if (/^(ORD|ORDER|ACC|ACCT|TXN|TRX|INV|TKT|INC|UPI|ID|NO|PIN|OTP|COD|GST|SKU|AM|PM|IST|UTC|GMT|Q|V)$/.test(m[1])) continue;
    out.add(`${m[1]}-${m[2]}`);
  }
  for (const m of text.matchAll(/\b([45]\d\d)\b(?=\s*(error|bad gateway|internal server|service unavailable|gateway time-?out))/gi)) out.add(`HTTP-${m[1]}`);
  // The same HTTP status written the other way round: "error 502", "gateway error 502", "HTTP 503", "status code 500".
  for (const m of text.matchAll(/\b(?:error|http|status)(?: code)?[:\s#]+([45]\d\d)\b/gi)) out.add(`HTTP-${m[1]}`);
  for (const m of text.matchAll(/\berror(?: code)?[:\s#]+([A-Z0-9][A-Z0-9-]{2,12})\b/gi)) if (/\d/.test(m[1])) out.add(m[1].toUpperCase());
  return out;
}
