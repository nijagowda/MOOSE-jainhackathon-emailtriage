import { AiBatchResponse, AiEmailAnalysis, GEMINI_RESPONSE_SCHEMA } from "./schema";
import { CLASSIFY_SYSTEM, classifyUserPrompt, type EmailForAi } from "./prompts";
import { callJson, configuredProviders, type ProviderName } from "./providers";
import { mapLimit } from "./http";

export interface AiResultOk {
  ok: true;
  analysis: AiEmailAnalysis;
  provider: ProviderName;
  model: string;
  latencyMs: number;
}
export interface AiResultErr {
  ok: false;
  error: string;
}
export type AiResult = AiResultOk | AiResultErr;

/** Runs one batch through one provider; returns validated results keyed by ref (invalid items are omitted). */
async function runBatch(provider: ProviderName, batch: EmailForAi[], timeoutMs: number) {
  const r = await callJson(provider, CLASSIFY_SYSTEM, classifyUserPrompt(batch), "classify", timeoutMs, GEMINI_RESPONSE_SCHEMA);
  const env = AiBatchResponse.safeParse(r.data);
  const out = new Map<string, AiResultOk>();
  const problems: string[] = [];
  if (!env.success) {
    problems.push(`${provider}: response did not match {results:[...]}`);
    return { out, problems };
  }
  const perItemLatency = Math.round(r.latencyMs / batch.length);
  for (const item of env.data.results) {
    if (!batch.some((b) => b.ref === item.ref)) continue; // ignore refs we never sent
    const parsed = AiEmailAnalysis.safeParse(item);
    if (parsed.success) {
      out.set(item.ref, { ok: true, analysis: parsed.data, provider, model: r.model, latencyMs: perItemLatency });
    } else {
      problems.push(`${provider}: ref ${item.ref} failed validation (${parsed.error.issues[0]?.path.join(".")}: ${parsed.error.issues[0]?.message})`);
    }
  }
  return { out, problems };
}

/**
 * Classifies emails with the provider chain (Gemini → Groq). Emails are batched to respect free-tier
 * rate limits; anything a provider fails on is retried on the next provider, one email at a time.
 * Emails that every provider fails on come back as {ok:false} with the real error — never a made-up answer.
 */
export async function analyzeEmails(
  emails: EmailForAi[],
  opts: { batchSize: number; concurrency: number; timeoutMs: number },
): Promise<Map<string, AiResult>> {
  const results = new Map<string, AiResult>();
  const providers = configuredProviders();
  if (providers.length === 0) {
    for (const e of emails) results.set(e.ref, { ok: false, error: "No AI provider configured (set GEMINI_API_KEY and/or GROQ_API_KEY)" });
    return results;
  }

  let remaining = emails;
  const errors = new Map<string, string[]>();
  const note = (ref: string, msg: string) => errors.set(ref, [...(errors.get(ref) ?? []), msg]);

  for (const [pi, provider] of providers.entries()) {
    if (remaining.length === 0) break;
    // First provider gets batches; fallbacks get single emails to isolate failures.
    const size = pi === 0 ? opts.batchSize : 1;
    const batches: EmailForAi[][] = [];
    for (let i = 0; i < remaining.length; i += size) batches.push(remaining.slice(i, i + size));

    await mapLimit(batches, opts.concurrency, async (batch) => {
      try {
        const { out, problems } = await runBatch(provider, batch, opts.timeoutMs);
        for (const [ref, res] of out) results.set(ref, res);
        for (const b of batch) if (!out.has(b.ref)) note(b.ref, problems.find((p) => p.includes(`ref ${b.ref} `)) ?? problems[0] ?? `${provider}: no result for this email`);
      } catch (e) {
        for (const b of batch) note(b.ref, (e as Error).message);
      }
    });
    remaining = remaining.filter((e) => !results.has(e.ref));
  }

  for (const e of remaining) results.set(e.ref, { ok: false, error: (errors.get(e.ref) ?? ["unknown AI failure"]).join(" | ").slice(0, 800) });
  return results;
}
