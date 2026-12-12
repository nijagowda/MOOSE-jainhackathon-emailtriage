/** Vector math + a deterministic lexical fallback used when no embedding model is reachable. */

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export function toBuffer(v: number[] | Float32Array): Buffer {
  const f = v instanceof Float32Array ? v : Float32Array.from(v);
  return Buffer.from(f.buffer, f.byteOffset, f.byteLength);
}

export function fromBuffer(b: Buffer | Uint8Array): Float32Array {
  const copy = new Uint8Array(b.byteLength);
  copy.set(b);
  return new Float32Array(copy.buffer);
}

const STOP = new Set(
  (
    "a an the and or but if then so to of in on at by for with from as is are was were be been being it its this that these those i me my we our you your he she they them their " +
    "hi hello dear thanks thank regards please kind best team support hey just also still again any can could would should will do does did have has had not no yes " +
    "am pm get got about there here what when where which who how all some more very really too up out into over than only own same such now"
  ).split(" "),
);

function stem(w: string): string {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith("es")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

export function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z0-9]{1,}/g) ?? []).filter((w) => !STOP.has(w)).map(stem);
}

/** Bag-of-words term frequencies (log-scaled). */
export function lexicalVector(text: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of tokens(text)) m.set(t, (m.get(t) ?? 0) + 1);
  for (const [k, v] of m) m.set(k, 1 + Math.log(v));
  return m;
}

export function lexicalCosine(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0,
    na = 0,
    nb = 0;
  for (const [k, v] of a) {
    na += v * v;
    const w = b.get(k);
    if (w) dot += v * w;
  }
  for (const v of b.values()) nb += v * v;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/** Dice coefficient over subject tokens (subjects are short, so set overlap works better than cosine). */
export function subjectSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return (2 * inter) / (ta.size + tb.size);
}

/**
 * Embedding cosines between unrelated support emails are rarely near 0, so raw scores are rescaled
 * into [0,1] using a floor. This is an initial, uncalibrated setting — tune it on the dev set only.
 */
export function rescaleEmbeddingCosine(c: number, floor = 0.55, ceil = 0.92): number {
  return Math.max(0, Math.min(1, (c - floor) / (ceil - floor)));
}
