export class AiError extends Error {
  constructor(
    message: string,
    public provider: string,
    public status?: number,
    public retryable = false,
  ) {
    super(message);
  }
}

/** fetch with a hard timeout and one controlled retry for 429/5xx/network errors. */
export async function fetchJson(
  provider: string,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  retries = 1,
  /** false = a 429 is not retried at all (used where a quota error will not clear within seconds). */
  retryRateLimit = true,
): Promise<unknown> {
  let attempt = 0;
  for (;;) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      const text = await res.text();
      if (!res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        const err = new AiError(`${provider} HTTP ${res.status}: ${text.slice(0, 300)}`, provider, res.status, retryable);
        // Rate limits (429) and overload (503) get extra attempts: they usually clear within seconds.
        if (retryable && !(res.status === 429 && !retryRateLimit) && attempt < retries + (res.status === 429 ? 2 : res.status === 503 ? 1 : 0)) {
          const ra = Number(res.headers.get("retry-after"));
          const hinted = /try again in ([\d.]+)s/i.exec(text); // Groq puts the wait in the message body
          const waitMs = Number.isFinite(ra) && ra > 0 ? ra * 1000 : hinted ? Number(hinted[1]) * 1000 + 250 : 1500 * (attempt + 1);
          await sleep(Math.min(waitMs, 30000));
          attempt++;
          continue;
        }
        throw err;
      }
      try {
        return JSON.parse(text);
      } catch {
        throw new AiError(`${provider} returned non-JSON HTTP body`, provider, res.status);
      }
    } catch (e) {
      if (e instanceof AiError) throw e;
      const aborted = (e as Error).name === "AbortError";
      const err = new AiError(
        aborted ? `${provider} timed out after ${timeoutMs}ms` : `${provider} network error: ${(e as Error).message}`,
        provider,
        undefined,
        true,
      );
      if (attempt < retries) {
        attempt++;
        await sleep(1000);
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Parses model text into JSON, tolerating ```json fences. Throws on anything else. */
export function parseModelJson(provider: string, text: string): unknown {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new AiError(`${provider} produced invalid JSON`, provider);
  }
}

/** Simple promise pool to cap concurrent provider calls during bulk processing. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}
