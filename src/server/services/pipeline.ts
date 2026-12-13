import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { emailAnalyses, emailIdentifiers, emails, embeddings, incidents, threadMatches, tickets, type TicketCategory } from "../db/schema";
import type { EmailRow, Exec } from "../db/types";
import { analyzeEmails } from "../ai/analyze";
import { aiConfig, geminiEmbed } from "../ai/providers";
import type { AiEmailAnalysis } from "../ai/schema";
import { now } from "./clock";
import { extract, type ExtractedId } from "./extract";
import { combineAnalysis, type CombinedAnalysis } from "./hybrid";
import { stripQuoted } from "./normalize";
import { detectInjection } from "./rules";
import { getSettings } from "./settings";
import type { Settings } from "./settings-defaults";
import { escalationSweep } from "./sla";
import { findThreadMatch, type MatchResult } from "./threading";
import { createTicket, mergeIntoTicket, raiseBaseUrgency } from "./tickets";
import { detectIncident } from "./incidents";
import { logActivity } from "./activity";
import { toBuffer } from "./similarity";
import { URGENCY_RANK, amountInUsd } from "./rules";
import { currentAgent, currentCompanyId, currentRole } from "../tenant";
import { autopilotAfterEmail, autopilotSweep, type EmailOutcome } from "./autopilot";
import { autopilotActions } from "../db/schema";
import { snapshotDb, tursoEnabled } from "../turso";

/** In-memory progress for the UI. The durable state is the emails.status column. */
type Progress = { running: boolean; total: number; done: number; failed: number; startedAt: number | null; lastRunMs: number | null; lastError: string | null };
type PipelineState = { progress: Progress; promise: Promise<void> | null };
const g = globalThis as unknown as { __pipelines?: Map<string, PipelineState> };
g.__pipelines ??= new Map();

/** One queue per company: processing for one workspace never blocks or reports on another. */
const requestPipelines = new WeakMap<object, PipelineState>();
function pipelineState(): PipelineState {
  const remote = snapshotDb("workspace:" + currentCompanyId());
  if (remote) {
    const existing = requestPipelines.get(remote);
    if (existing) return existing;
    const state = { progress: { running: false, total: 0, done: 0, failed: 0, startedAt: null, lastRunMs: null, lastError: null }, promise: null };
    requestPipelines.set(remote, state);
    return state;
  }
  const key = currentCompanyId() ?? "_default";
  let st = g.__pipelines!.get(key);
  if (!st) {
    st = { progress: { running: false, total: 0, done: 0, failed: 0, startedAt: null, lastRunMs: null, lastError: null }, promise: null };
    g.__pipelines!.set(key, st);
  }
  return st;
}

export function pipelineProgress(): Progress {
  return { ...pipelineState().progress };
}

/** Starts processing pending emails if not already running. Returns the running promise. */
export function kickProcessing(): Promise<void> {
  const state = pipelineState();
  if (state.promise) return state.promise;
  state.promise = processAllPending()
    .catch((e) => {
      state.progress.lastError = (e as Error).message;
      console.error("[pipeline] fatal", e);
    })
    .finally(() => {
      state.promise = null;
      state.progress.running = false;
    });
  return state.promise;
}

async function processAllPending() {
  const db = getDb();
  const p = pipelineState().progress;
  const started = performance.now();
  Object.assign(p, { running: true, done: 0, failed: 0, startedAt: Date.now(), lastError: null });
  for (;;) {
    const settings = getSettings();
    const chunkSize = settings.ai.batchSize * settings.ai.concurrency * 2;
    const pendingCount = db.select({ n: sql<number>`count(*)` }).from(emails).where(eq(emails.status, "pending")).get()?.n ?? 0;
    p.total = p.done + p.failed + pendingCount;
    if (pendingCount === 0) break;
    const chunk = db.select().from(emails).where(eq(emails.status, "pending")).orderBy(asc(emails.receivedAt), asc(emails.id)).limit(chunkSize).all();
    const ids = chunk.map((e) => e.id);
    db.update(emails).set({ status: "processing" }).where(inArray(emails.id, ids)).run();
    for (const e of chunk) db.update(emails).set({ attempts: e.attempts + 1 }).where(eq(emails.id, e.id)).run();
    const res = await processChunk(chunk, settings);
    p.done += res.ok;
    p.failed += res.failed;
  }
  escalationSweep(db, now(), getSettings());
  autopilotSweep(db, now(), getSettings());
  p.lastRunMs = Math.round(performance.now() - started);
}

/** AI calls happen outside DB transactions; each email is then committed atomically on its own. */
export async function processChunk(chunk: EmailRow[], settings: Settings): Promise<{ ok: number; failed: number }> {
  const db = getDb();
  // Classification and embeddings are independent, so they run at the same time: the batch takes as long
  // as the slower call instead of both added together.
  let vectors: Map<number, { model: string; vector: number[] }> = new Map();
  let embedError: string | null = null;
  const [ai] = await Promise.all([
    analyzeEmails(
      chunk.map((e) => ({ ref: String(e.id), fromName: e.fromName, fromEmail: e.fromEmail, subject: e.subject, body: e.body })),
      settings.ai,
    ),
    geminiEmbed(
      chunk.map((e) => `${e.subject}\n${stripQuoted(e.body)}`),
      settings.ai.timeoutMs,
    )
      .then((emb) => {
        if (emb) vectors = new Map(chunk.map((e, i) => [e.id, { model: emb.model, vector: emb.vectors[i] }]));
      })
      .catch((e) => {
        embedError = (e as Error).message;
      }),
  ]);

  let ok = 0;
  let failed = 0;
  for (const email of chunk) {
    const r = ai.get(String(email.id));
    const aiAnalysis = r?.ok ? r.analysis : null;
    // "No provider configured" is a mode, not a failure: don't stamp it on every email.
    const aiError = r && !r.ok && !r.error.startsWith("No AI provider configured") ? r.error : null;
    if (!aiAnalysis && !settings.ai.fallbackToRules) {
      db.update(emails).set({ status: "failed", lastError: aiError ?? "AI unavailable" }).where(eq(emails.id, email.id)).run();
      failed++;
      continue;
    }
    try {
      db.transaction((tx) => {
        processOne(tx, email, aiAnalysis, r?.ok ? { provider: r.provider, model: r.model, latencyMs: r.latencyMs } : null, aiError, vectors.get(email.id) ?? null, settings, now());
      });
      if (embedError) db.update(emails).set({ lastError: `Embeddings unavailable, used lexical similarity: ${embedError}`.slice(0, 500) }).where(eq(emails.id, email.id)).run();
      ok++;
    } catch (e) {
      console.error("[pipeline] email", email.id, e);
      db.update(emails).set({ status: "failed", lastError: (e as Error).message.slice(0, 800) }).where(eq(emails.id, email.id)).run();
      failed++;
    }
  }
  return { ok, failed };
}

export function processOne(
  tx: Exec,
  email: EmailRow,
  ai: AiEmailAnalysis | null,
  aiMeta: { provider: "gemini" | "groq"; model: string; latencyMs: number } | null,
  aiError: string | null,
  vec: { model: string; vector: number[] } | null,
  settings: Settings,
  nowMs: number,
) {
  const extraction = extract(email.subject, email.body);
  const c = combineAnalysis(email.subject, email.body, extraction, ai, settings.routing.highValueRefundAmount);

  tx.delete(emailAnalyses).where(eq(emailAnalyses.emailId, email.id)).run();
  tx.insert(emailAnalyses)
    .values({
      emailId: email.id,
      category: c.category,
      categorySource: c.categorySource,
      reasoningTags: c.reasoningTags,
      reasoning: c.reasoning,
      sentiment: c.sentiment,
      llmUrgency: c.llmUrgency,
      ruleUrgency: c.ruleUrgency,
      finalUrgency: c.finalUrgency,
      urgencyFactors: c.urgencyFactors,
      urgencyExplanation: c.urgencyExplanation,
      summary: c.summary,
      requestedAction: c.requestedAction,
      product: c.product,
      amount: c.amount,
      currency: c.currency,
      isFollowUp: c.isFollowUp,
      injectionSuspected: c.injectionSuspected,
      confidence: c.confidence,
      provider: aiMeta?.provider ?? "rules",
      model: aiMeta?.model ?? null,
      latencyMs: aiMeta?.latencyMs ?? null,
      aiError,
      createdAt: new Date(nowMs),
    })
    .run();
  tx.delete(emailIdentifiers).where(eq(emailIdentifiers.emailId, email.id)).run();
  for (const id of c.ids) tx.insert(emailIdentifiers).values({ emailId: email.id, kind: id.kind, value: id.value, raw: id.raw, source: id.source }).onConflictDoNothing().run();
  if (vec) {
    tx.insert(embeddings)
      .values({ emailId: email.id, model: vec.model, dims: vec.vector.length, vector: toBuffer(vec.vector) })
      .onConflictDoUpdate({ target: embeddings.emailId, set: { model: vec.model, dims: vec.vector.length, vector: toBuffer(vec.vector) } })
      .run();
  }
  if (c.injectionSuspected) {
    logActivity(tx, { emailId: email.id, type: "injection_flagged", actor: "system", message: "Email contains instructions aimed at the AI. Treated as data; LLM urgency ignored and rule checks enforced.", at: nowMs });
  }
  if (email.hiddenText) {
    const hiddenInjection = detectInjection(email.hiddenText).injectionSuspected;
    if (hiddenInjection) tx.update(emailAnalyses).set({ injectionSuspected: true }).where(eq(emailAnalyses.emailId, email.id)).run();
    logActivity(tx, {
      emailId: email.id,
      type: hiddenInjection ? "injection_flagged" : "hidden_content_removed",
      actor: "system",
      message: hiddenInjection
        ? "The HTML contained hidden instructions aimed at the AI. They were removed before analysis, so the AI never saw them."
        : "The HTML contained hidden text (e.g. a preheader). It was removed before analysis and kept for review.",
      at: nowMs,
    });
  }

  if (c.category === "spam") {
    tx.insert(threadMatches).values({ emailId: email.id, decision: "skipped_spam", blockers: [], explanation: ["Spam is kept out of the ticket queue and SLA tracking."], candidates: [], createdAt: new Date(nowMs) }).run();
    tx.update(emails).set({ status: "processed", ticketId: null, lastError: aiError ? `AI fallback to rules: ${aiError}`.slice(0, 800) : null }).where(eq(emails.id, email.id)).run();
    autopilotAfterEmail(tx, email, c, { type: "spam" }, settings, nowMs);
    return;
  }

  const match = findThreadMatch(
    tx,
    {
      emailId: email.id,
      customerId: email.customerId,
      normalizedSubject: email.normalizedSubject,
      subject: email.subject,
      body: email.body,
      inReplyTo: email.inReplyTo,
      references: email.references,
      category: c.category,
      isFollowUp: c.isFollowUp,
      isContentlessFollowUp: c.isContentlessFollowUp,
      ids: c.ids,
      vector: vec ? Float32Array.from(vec.vector) : null,
      vectorModel: vec?.model ?? null,
    },
    nowMs,
    settings.matching,
  );
  const outcome = applyMatch(tx, email, c, match, settings, nowMs, "system");
  // Triage is finished; policy code now decides what to do about the email (reply, refund, close, or ask a person).
  autopilotAfterEmail(tx, email, c, outcome, settings, nowMs);
  tx.update(emails).set({ lastError: aiError ? `AI fallback to rules: ${aiError}`.slice(0, 800) : null }).where(eq(emails.id, email.id)).run();
}

function recordMatch(tx: Exec, emailId: number, match: MatchResult, decision: "auto_merged" | "new_ticket" | "needs_review" | "review_merged" | "review_new_ticket", nowMs: number, ticketId: number | null) {
  const b = match.best;
  tx.insert(threadMatches)
    .values({
      emailId,
      candidateTicketId: ticketId,
      decision,
      totalScore: b?.total ?? null,
      senderScore: b?.sender ?? null,
      identifierScore: b?.identifier ?? null,
      subjectScore: b?.subject ?? null,
      semanticScore: b?.semantic ?? null,
      semanticMethod: b?.semanticMethod ?? null,
      blockers: match.candidates.flatMap((c) => c.blockers.map((x) => `TKT-${c.ticketId}: ${x}`)).slice(0, 10),
      explanation: match.explanation,
      candidates: match.candidates.slice(0, 5),
      createdAt: new Date(nowMs),
    })
    .run();
}

function applyMatch(tx: Exec, email: EmailRow, c: CombinedAnalysis, match: MatchResult, settings: Settings, nowMs: number, actor: "system" | "user"): EmailOutcome {
  const category = c.category as TicketCategory;
  if (match.decision === "review") {
    recordMatch(tx, email.id, match, "needs_review", nowMs, match.ticketId);
    tx.update(emails).set({ status: "needs_review", ticketId: null }).where(eq(emails.id, email.id)).run();
    logActivity(tx, { emailId: email.id, type: "needs_review", actor: "system", message: `Ambiguous thread match: ${match.explanation[0]}`, at: nowMs });
    return { type: "review", suggestedTicketId: match.ticketId, explanation: match.explanation };
  }
  if (match.decision === "merge" && match.ticketId) {
    const t = mergeIntoTicket(
      tx,
      match.ticketId,
      { emailId: email.id, receivedAt: email.receivedAt.getTime(), category, sentiment: c.sentiment, urgency: c.finalUrgency, summary: c.summary, amount: c.amount == null ? null : amountInUsd(c.amount, c.currency), isContentlessFollowUp: c.isContentlessFollowUp, explanation: match.explanation, scores: match.best, actor },
      nowMs,
      settings,
    );
    recordMatch(tx, email.id, match, actor === "user" ? "review_merged" : "auto_merged", nowMs, t.id);
    tx.update(emails).set({ status: "processed" }).where(eq(emails.id, email.id)).run();
    // A follow-up like "any update?" has no issue type of its own: it inherits the thread's category.
    if (c.isFollowUp && c.category === "general_inquiry" && t.category !== "general_inquiry") {
      const a = tx.select().from(emailAnalyses).where(eq(emailAnalyses.emailId, email.id)).get();
      if (a) {
        tx.update(emailAnalyses)
          .set({ category: t.category, reasoning: `${a.reasoning} [Category inherited from thread TKT-${t.id}: follow-up without its own issue type.]`, reasoningTags: [...a.reasoningTags, "inherited_from_thread"] })
          .where(eq(emailAnalyses.emailId, email.id))
          .run();
      }
    }
    linkIncident(tx, t, nowMs, settings);
    return { type: "merged", ticket: t, explanation: match.explanation };
  }
  const t = createTicket(
    tx,
    { emailId: email.id, customerId: email.customerId, subject: email.subject, receivedAt: email.receivedAt.getTime(), category, sentiment: c.sentiment, urgency: c.finalUrgency, summary: c.summary, amount: c.amount == null ? null : amountInUsd(c.amount, c.currency), isContentlessFollowUp: c.isContentlessFollowUp },
    nowMs,
    settings,
    match.explanation,
  );
  recordMatch(tx, email.id, match, actor === "user" ? "review_new_ticket" : "new_ticket", nowMs, t.id);
  tx.update(emails).set({ status: "processed" }).where(eq(emails.id, email.id)).run();
  linkIncident(tx, t, nowMs, settings);
  return { type: "new", ticket: t, explanation: match.explanation };
}

/**
 * Links the ticket to a cross-customer incident if one is forming. Every open ticket in a high or critical
 * incident takes at least the incident's severity: one customer's calm follow-up doesn't make a shared outage less urgent.
 */
function linkIncident(tx: Exec, t: Parameters<typeof detectIncident>[1], nowMs: number, settings: Settings) {
  const incidentId = detectIncident(tx, t, nowMs, settings.incidents);
  if (incidentId == null) return;
  const inc = tx.select().from(incidents).where(eq(incidents.id, incidentId)).get();
  if (!inc || URGENCY_RANK[inc.severity] < URGENCY_RANK.high) return;
  const members = tx.select().from(tickets).where(eq(tickets.incidentId, incidentId)).all();
  const customers = new Set(members.map((m) => m.customerId)).size;
  for (const m of members) raiseBaseUrgency(tx, m.id, inc.severity, `part of incident INC-${incidentId} (${customers} customers affected, severity ${inc.severity})`, nowMs, settings);
}

/** Human decision on an ambiguous match: merge into a chosen ticket, or open a new one. */
export function resolveReview(emailId: number, action: { type: "merge"; ticketId: number } | { type: "new" }) {
  const db = getDb();
  const settings = getSettings();
  const nowMs = now();
  return db.transaction((tx) => {
    const email = tx.select().from(emails).where(eq(emails.id, emailId)).get();
    if (!email) throw new Error("Email not found");
    if (email.status !== "needs_review") throw new Error("Email is not awaiting review");
    const a = tx.select().from(emailAnalyses).where(eq(emailAnalyses.emailId, emailId)).get();
    if (!a || a.category === "spam") throw new Error("Email analysis missing");
    const ids = tx.select().from(emailIdentifiers).where(eq(emailIdentifiers.emailId, emailId)).all();
    const c = {
      category: a.category,
      sentiment: a.sentiment,
      finalUrgency: a.finalUrgency,
      summary: a.summary,
      amount: a.amount,
      currency: a.currency,
      isContentlessFollowUp: a.isFollowUp,
      ids: ids.map((i) => ({ kind: i.kind, value: i.value, raw: i.raw, source: i.source }) as ExtractedId),
    } as unknown as CombinedAnalysis;
    if (action.type === "merge") {
      const t = tx.select().from(tickets).where(eq(tickets.id, action.ticketId)).get();
      if (!t) throw new Error("Ticket not found");
      if (t.customerId !== email.customerId) {
        // Only allowed when the matcher itself suggested this ticket (a reply from the customer's other address).
        const suggested = tx.select().from(threadMatches).where(and(eq(threadMatches.emailId, emailId), eq(threadMatches.decision, "needs_review"))).all().some((m) => m.candidateTicketId === t.id);
        if (!suggested) throw new Error("Refused: cannot merge an email into another customer's ticket");
      }
      applyMatch(tx, email, c, { decision: "merge", ticketId: t.id, best: null, candidates: [], explanation: [`Merged into TKT-${t.id} by an agent after review.`] }, settings, nowMs, "user");
    } else {
      applyMatch(tx, email, c, { decision: "new", ticketId: null, best: null, candidates: [], explanation: ["Agent decided this is a new issue after review."] }, settings, nowMs, "user");
    }
    // If autopilot had put this question in the Needs-you queue, it is answered now.
    tx.update(autopilotActions)
      .set({ status: action.type === "merge" ? "approved" : "declined", decidedBy: currentRoleName(), decidedVia: currentAgent(), decidedAt: new Date(nowMs) })
      .where(and(eq(autopilotActions.emailId, emailId), eq(autopilotActions.kind, "thread_review"), eq(autopilotActions.status, "pending")))
      .run();
    return tx.select().from(emails).where(eq(emails.id, emailId)).get();
  });
}
const currentRoleName = () => currentRole() ?? "support";

/** A person says an email filed as spam is a real customer email: give it a ticket after all. */
export function rescueSpam(emailId: number) {
  const db = getDb();
  const settings = getSettings();
  const nowMs = now();
  return db.transaction((tx) => {
    const email = tx.select().from(emails).where(eq(emails.id, emailId)).get();
    const a = tx.select().from(emailAnalyses).where(eq(emailAnalyses.emailId, emailId)).get();
    if (!email || !a) throw new Error("Email not found");
    if (a.category !== "spam" || email.ticketId) throw new Error("Refused: this email is not filed as spam");
    tx.update(emailAnalyses)
      .set({ category: "general_inquiry", reasoning: `${a.reasoning} [A person marked this as not spam.]`, reasoningTags: [...a.reasoningTags, "human_override"] })
      .where(eq(emailAnalyses.emailId, emailId))
      .run();
    tx.delete(threadMatches).where(eq(threadMatches.emailId, emailId)).run();
    const c = { category: "general_inquiry", sentiment: a.sentiment, finalUrgency: a.finalUrgency, summary: a.summary, amount: a.amount, currency: a.currency, isContentlessFollowUp: false, isFollowUp: false, ids: [] } as unknown as CombinedAnalysis;
    const out = applyMatch(tx, email, c, { decision: "new", ticketId: null, best: null, candidates: [], explanation: ["A person marked this email as not spam."] }, settings, nowMs, "user");
    return out.type === "new" ? out.ticket.id : null;
  });
}

export function retryFailed(emailId?: number): number {
  const db = getDb();
  const cond = emailId ? and(eq(emails.id, emailId), eq(emails.status, "failed")) : eq(emails.status, "failed");
  const res = db.update(emails).set({ status: "pending", lastError: null }).where(cond).run();
  if (res.changes > 0 && !tursoEnabled()) void kickProcessing();
  return res.changes;
}

export function aiStatus() {
  const c = aiConfig();
  return {
    providers: [
      { name: "gemini", configured: !!c.gemini.key && !c.disabled, models: { classify: c.gemini.classifyModel, reasoning: c.gemini.reasoningModel, embedding: c.gemini.embedModel } },
      { name: "groq", configured: !!c.groq.key && !c.disabled, models: { classify: c.groq.model } },
    ],
    mode: c.disabled || (!c.gemini.key && !c.groq.key) ? "rules_only" : "ai",
  };
}
