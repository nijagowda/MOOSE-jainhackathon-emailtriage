import { AiError, fetchJson, parseModelJson } from "./http";

/**
 * Provider adapters. Server-side only: keys come from process.env and are never sent to the browser.
 * Model names are configuration, not code — verify current free-tier models in Google AI Studio / Groq console.
 */
export type ProviderName = "gemini" | "groq";
export type ModelRole = "classify" | "reasoning";

export interface JsonCallResult {
  data: unknown;
  provider: ProviderName;
  model: string;
  latencyMs: number;
}

export function aiConfig() {
  return {
    gemini: {
      key: process.env.GEMINI_API_KEY?.trim() || null,
      classifyModel: process.env.GEMINI_CLASSIFY_MODEL?.trim() || "gemini-3.5-flash-lite",
      reasoningModel: process.env.GEMINI_REASONING_MODEL?.trim() || "gemini-3.5-flash",
      embedModel: process.env.GEMINI_EMBED_MODEL?.trim() || "gemini-embedding-001",
    },
    groq: {
      key: process.env.GROQ_API_KEY?.trim() || null,
      model: process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b",
    },
    disabled: process.env.AI_DISABLED === "1",
  };
}

export function configuredProviders(): ProviderName[] {
  const c = aiConfig();
  if (c.disabled) return [];
  const list: ProviderName[] = [];
  if (c.gemini.key) list.push("gemini");
  if (c.groq.key) list.push("groq");
  return list;
}

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

// Some models reject responseSchema; remember that per model and fall back to plain JSON mode + Zod.
const schemaUnsupported = new Set<string>();

async function geminiJson(
  system: string,
  user: string,
  role: ModelRole,
  timeoutMs: number,
  responseSchema?: object,
  modelOverride?: string,
): Promise<JsonCallResult> {
  const c = aiConfig().gemini;
  if (!c.key) throw new AiError("GEMINI_API_KEY not set", "gemini");
  const model = modelOverride ?? (role === "classify" ? c.classifyModel : c.reasoningModel);
  const useSchema = responseSchema && !schemaUnsupported.has(model);
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: user }] }],
    generationConfig: {
      temperature: role === "classify" ? 0 : 0.4,
      responseMimeType: "application/json",
      ...(useSchema ? { responseSchema } : {}),
    },
  };
  const started = performance.now();
  let json: unknown;
  try {
    json = await fetchJson(
      "gemini",
      `${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent`,
      { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": c.key }, body: JSON.stringify(body) },
      timeoutMs,
    );
  } catch (e) {
    if (useSchema && e instanceof AiError && e.status === 400 && /schema/i.test(e.message)) {
      schemaUnsupported.add(model);
      return geminiJson(system, user, role, timeoutMs, undefined, modelOverride);
    }
    throw e;
  }
  const j = json as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string }>;
    promptFeedback?: { blockReason?: string };
  };
  if (j.promptFeedback?.blockReason) throw new AiError(`gemini blocked prompt: ${j.promptFeedback.blockReason}`, "gemini");
  const parts = j.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("");
  if (!text) throw new AiError(`gemini returned no text (finishReason=${j.candidates?.[0]?.finishReason ?? "?"})`, "gemini");
  return { data: parseModelJson("gemini", text), provider: "gemini", model, latencyMs: Math.round(performance.now() - started) };
}

async function groqJson(system: string, user: string, role: ModelRole, timeoutMs: number): Promise<JsonCallResult> {
  const c = aiConfig().groq;
  if (!c.key) throw new AiError("GROQ_API_KEY not set", "groq");
  const started = performance.now();
  const json = (await fetchJson(
    "groq",
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${c.key}` },
      body: JSON.stringify({
        model: c.model,
        temperature: role === "classify" ? 0 : 0.4,
        response_format: { type: "json_object" },
        // gpt-oss models "think" before answering; low effort keeps us inside the free tier's tokens-per-minute limit.
        ...(c.model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    },
    timeoutMs,
  )) as { choices?: Array<{ message?: { content?: string } }> };
  const text = json.choices?.[0]?.message?.content;
  if (!text) throw new AiError("groq returned no content", "groq");
  return { data: parseModelJson("groq", text), provider: "groq", model: c.model, latencyMs: Math.round(performance.now() - started) };
}

export async function callJson(
  provider: ProviderName,
  system: string,
  user: string,
  role: ModelRole,
  timeoutMs: number,
  geminiSchema?: object,
): Promise<JsonCallResult> {
  if (provider === "groq") return groqJson(system, user, role, timeoutMs);
  try {
    return await geminiJson(system, user, role, timeoutMs, geminiSchema);
  } catch (e) {
    // Overload (503) or rate limit (429) is per model on Google's side: try the other Gemini model before
    // giving up on Gemini, so a busy Flash-Lite doesn't push everything onto the much smaller Groq quota.
    const c = aiConfig().gemini;
    const alt = role === "classify" ? c.reasoningModel : c.classifyModel;
    const primary = role === "classify" ? c.classifyModel : c.reasoningModel;
    if (e instanceof AiError && e.retryable && alt !== primary) {
      try {
        return await geminiJson(system, user, role, timeoutMs, geminiSchema, alt);
      } catch (e2) {
        throw new AiError(`${e.message.slice(0, 160)} | fallback ${alt}: ${(e2 as Error).message.slice(0, 160)}`, "gemini", (e2 as AiError).status, (e2 as AiError).retryable);
      }
    }
    throw e;
  }
}

/** Gemini embeddings (batch). Returns null when not configured; throws on API failure. */
const embedBreaker = globalThis as unknown as { __embedPausedUntil?: number; __embedPauseReason?: string };
const EMBED_PAUSE_MS = 10 * 60_000;

export async function geminiEmbed(texts: string[], timeoutMs: number): Promise<{ model: string; vectors: number[][] } | null> {
  const c = aiConfig();
  if (c.disabled || !c.gemini.key || texts.length === 0) return null;
  // Circuit breaker: once the embedding quota is exhausted, skip the call for a while instead of
  // waiting on it for every batch. Similarity then uses the built-in word-based method.
  if ((embedBreaker.__embedPausedUntil ?? 0) > Date.now()) {
    throw new AiError(`embeddings paused after a quota error (${embedBreaker.__embedPauseReason ?? "429"})`, "gemini-embed", 429);
  }
  const model = c.gemini.embedModel;
  let json: { embeddings?: Array<{ values?: number[] }> };
  try {
    json = (await embedRequest(model, c.gemini.key, texts, Math.min(timeoutMs, 8000))) as typeof json;
  } catch (e) {
    if (e instanceof AiError && e.status === 429) {
      embedBreaker.__embedPausedUntil = Date.now() + EMBED_PAUSE_MS;
      embedBreaker.__embedPauseReason = /quota/i.test(e.message) ? "quota exceeded" : "rate limited";
    }
    throw e;
  }
  const vectors = (json.embeddings ?? []).map((e) => e.values ?? []);
  if (vectors.length !== texts.length || vectors.some((v) => v.length === 0)) {
    throw new AiError("gemini-embed returned an unexpected number of vectors", "gemini-embed");
  }
  return { model, vectors };
}

function embedRequest(model: string, key: string, texts: string[], timeoutMs: number) {
  return fetchJson(
    "gemini-embed",
    `${GEMINI_BASE}/models/${encodeURIComponent(model)}:batchEmbedContents`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        requests: texts.map((t) => ({
          model: `models/${model}`,
          content: { parts: [{ text: t.slice(0, 6000) }] },
          taskType: "SEMANTIC_SIMILARITY",
        })),
      }),
    },
    timeoutMs,
    0,
    false,
  );
}

/** Lightweight reachability check used by the Settings page. */
export async function checkProvider(provider: ProviderName): Promise<{ ok: boolean; model: string; latencyMs?: number; error?: string }> {
  const c = aiConfig();
  const model = provider === "gemini" ? c.gemini.classifyModel : c.groq.model;
  try {
    const r = await callJson(provider, 'Reply with JSON {"ok":true}.', "ping", "classify", 15000);
    return { ok: (r.data as { ok?: boolean })?.ok === true, model, latencyMs: r.latencyMs };
  } catch (e) {
    return { ok: false, model, error: (e as Error).message };
  }
}
