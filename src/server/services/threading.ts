import { and, eq, gte, inArray, isNotNull, ne, or } from "drizzle-orm";
import { emailIdentifiers, emails, embeddings, tickets, type Category } from "../db/schema";
import type { Exec, TicketRow } from "../db/types";
import type { ExtractedId } from "./extract";
import { stripQuoted } from "./normalize";
import { cosine, fromBuffer, lexicalCosine, lexicalVector, rescaleEmbeddingCosine, subjectSimilarity } from "./similarity";
import type { Settings } from "./settings-defaults";

/**
 * Multi-stage thread matcher.
 *  A. exact duplicates are removed before this runs (message-id / content hash, DB unique constraints)
 *  B. candidate retrieval: reply headers, same-customer recent tickets, shared order/account/transaction ids
 *  C. semantic similarity: Gemini embeddings when available, lexical cosine otherwise (labeled as such)
 *  D. weighted hybrid score with hard safety blockers, then merge / human review / new ticket
 */

export interface IncomingEmail {
  emailId: number;
  customerId: number;
  normalizedSubject: string;
  subject: string;
  body: string;
  inReplyTo: string | null;
  references: string | null;
  category: Category;
  isFollowUp: boolean;
  isContentlessFollowUp: boolean;
  ids: ExtractedId[];
  vector: Float32Array | null;
  vectorModel: string | null;
}

export interface CandidateScore {
  ticketId: number;
  title: string;
  sender: number;
  identifier: number | null;
  subject: number | null;
  semantic: number | null;
  semanticMethod: "embedding" | "lexical" | null;
  total: number;
  blockers: string[];
  reasons: string[];
  headerMatch: boolean;
}

export interface MatchResult {
  decision: "merge" | "review" | "new";
  ticketId: number | null;
  best: CandidateScore | null;
  candidates: CandidateScore[];
  explanation: string[];
}

const GENERIC_SUBJECTS = new Set(["", "help", "question", "urgent", "hello", "hi", "issue", "problem", "support", "request", "query", "no subject", "complaint", "follow up", "follow-up", "update"]);

function parseMessageIds(...headers: (string | null)[]): string[] {
  const ids = new Set<string>();
  for (const h of headers) {
    if (!h) continue;
    for (const m of h.match(/<[^>]+>|[^\s,<>]+@[^\s,<>]+|[^\s,<>]+/g) ?? []) ids.add(m.replace(/[<>]/g, "").trim());
  }
  return [...ids].filter(Boolean);
}

function idScore(incoming: ExtractedId[], existing: ExtractedId[]) {
  const kinds = ["order", "transaction", "account"] as const;
  let matched: string | null = null;
  const conflicts: string[] = [];
  let comparable = false;
  for (const k of kinds) {
    const a = new Set(incoming.filter((i) => i.kind === k).map((i) => i.value));
    const b = new Set(existing.filter((i) => i.kind === k).map((i) => i.value));
    if (a.size === 0 || b.size === 0) continue;
    comparable = true;
    const overlap = [...a].find((v) => b.has(v));
    if (overlap) matched ??= `${k} ${incoming.find((i) => i.kind === k && i.value === overlap)?.raw ?? overlap}`;
    else conflicts.push(`conflicting_${k}_id`);
  }
  if (!comparable) return { score: null as number | null, matched: null, conflicts: [] as string[] };
  return { score: matched ? 1 : 0, matched, conflicts: matched ? [] : conflicts };
}

export function findThreadMatch(db: Exec, inc: IncomingEmail, nowMs: number, cfg: Settings["matching"]): MatchResult {
  const DAY = 86_400_000;
  const reopenSince = new Date(nowMs - cfg.reopenWindowDays * DAY);
  const activeSince = new Date(nowMs - cfg.candidateWindowDays * DAY);

  // ---- Stage B: candidate retrieval -------------------------------------------------------
  const candidateIds = new Set<number>();
  const headerTicketIds = new Set<number>();

  const refIds = parseMessageIds(inc.inReplyTo, inc.references);
  if (refIds.length) {
    const rows = db
      .select({ ticketId: emails.ticketId })
      .from(emails)
      .where(and(inArray(emails.messageId, refIds), isNotNull(emails.ticketId)))
      .all();
    for (const r of rows) if (r.ticketId) headerTicketIds.add(r.ticketId), candidateIds.add(r.ticketId);
  }

  const sameCustomer = db
    .select({ id: tickets.id })
    .from(tickets)
    .where(
      and(
        eq(tickets.customerId, inc.customerId),
        gte(tickets.lastActivityAt, activeSince),
        or(ne(tickets.status, "resolved"), gte(tickets.resolvedAt, reopenSince)),
      ),
    )
    .all();
  for (const r of sameCustomer) candidateIds.add(r.id);

  if (inc.ids.length) {
    const conds = inc.ids.map((i) => and(eq(emailIdentifiers.kind, i.kind), eq(emailIdentifiers.value, i.value)));
    const rows = db
      .select({ ticketId: emails.ticketId })
      .from(emailIdentifiers)
      .innerJoin(emails, eq(emails.id, emailIdentifiers.emailId))
      .where(and(or(...conds), isNotNull(emails.ticketId), ne(emails.id, inc.emailId)))
      .all();
    for (const r of rows) if (r.ticketId) candidateIds.add(r.ticketId);
  }

  if (candidateIds.size === 0) {
    return { decision: "new", ticketId: null, best: null, candidates: [], explanation: ["No existing ticket shares this sender, thread headers or identifiers → new ticket."] };
  }

  const ticketRows = db.select().from(tickets).where(inArray(tickets.id, [...candidateIds])).all();
  const ticketEmails = db
    .select({ id: emails.id, ticketId: emails.ticketId, normalizedSubject: emails.normalizedSubject, subject: emails.subject, body: emails.body })
    .from(emails)
    .where(inArray(emails.ticketId, [...candidateIds]))
    .all();
  const emailIdsOfCandidates = ticketEmails.map((e) => e.id);
  const idRows = emailIdsOfCandidates.length
    ? db.select().from(emailIdentifiers).where(inArray(emailIdentifiers.emailId, emailIdsOfCandidates)).all()
    : [];
  const vecRows =
    inc.vector && emailIdsOfCandidates.length
      ? db.select().from(embeddings).where(inArray(embeddings.emailId, emailIdsOfCandidates)).all()
      : [];
  const vecByEmail = new Map(vecRows.filter((v) => v.model === inc.vectorModel).map((v) => [v.emailId, fromBuffer(v.vector)]));

  const incText = `${inc.subject}\n${stripQuoted(inc.body)}`;
  const incLex = lexicalVector(incText);
  const openSameCustomer = ticketRows.filter((t) => t.customerId === inc.customerId && t.status !== "resolved");
  // When the customer has no open ticket, their most recently resolved one (inside the reopen window) is where a
  // follow-up belongs: "Still no response!!" after autopilot closed the refund must reopen it, not start a new ticket.
  const lastResolved =
    openSameCustomer.length === 0
      ? ticketRows
          .filter((t) => t.customerId === inc.customerId && t.status === "resolved" && t.resolvedAt && t.resolvedAt.getTime() >= reopenSince.getTime())
          .sort((a, b) => b.lastActivityAt.getTime() - a.lastActivityAt.getTime())[0]
      : undefined;
  /** The customer's one live conversation: their only open ticket, or (with none open) their last recently resolved one. */
  const isOnlyLive = (t: TicketRow) => (t.status !== "resolved" ? openSameCustomer.length === 1 : lastResolved?.id === t.id);

  // ---- Stage C + D: score each candidate ----------------------------------------------------
  const scored: CandidateScore[] = ticketRows.map((t: TicketRow) => {
    const tEmails = ticketEmails.filter((e) => e.ticketId === t.id);
    const tIds = idRows
      .filter((r) => tEmails.some((e) => e.id === r.emailId))
      .map((r) => ({ kind: r.kind, value: r.value, raw: r.raw, source: r.source }) as ExtractedId);
    const blockers: string[] = [];
    const reasons: string[] = [];
    const headerMatch = headerTicketIds.has(t.id);

    const sender = t.customerId === inc.customerId ? 1 : 0;
    if (!sender) blockers.push("different_customer");

    const ids = idScore(inc.ids, tIds);
    blockers.push(...ids.conflicts);
    if (ids.matched) reasons.push(`Same ${ids.matched}.`);

    const genericSubject = GENERIC_SUBJECTS.has(inc.normalizedSubject);
    const subject = genericSubject ? null : Math.max(0, ...tEmails.map((e) => subjectSimilarity(inc.normalizedSubject, e.normalizedSubject)));

    let semantic: number | null = null;
    let semanticMethod: CandidateScore["semanticMethod"] = null;
    const vecs = tEmails.map((e) => vecByEmail.get(e.id)).filter(Boolean) as Float32Array[];
    if (inc.vector && vecs.length) {
      semantic = Math.max(...vecs.map((v) => rescaleEmbeddingCosine(cosine(inc.vector!, v))));
      semanticMethod = "embedding";
    } else if (tEmails.length) {
      semantic = Math.min(1, 1.5 * Math.max(...tEmails.map((e) => lexicalCosine(incLex, lexicalVector(`${e.subject}\n${stripQuoted(e.body)}`)))));
      semanticMethod = "lexical";
    }

    // Weighted score; missing signals are dropped and the remaining weights renormalised.
    const w = cfg.weights;
    const parts: Array<[number, number | null]> = [
      [w.sender, sender],
      [w.identifier, ids.score],
      [w.subject, subject],
      [w.semantic, semantic],
    ];
    const usable = parts.filter(([, v]) => v != null) as Array<[number, number]>;
    const wsum = usable.reduce((s, [wt]) => s + wt, 0);
    let total = wsum > 0 ? usable.reduce((s, [wt, v]) => s + wt * v, 0) / wsum : 0;

    if (headerMatch && sender) {
      total = Math.max(total, 0.95);
      reasons.push("Email is a reply to a message already in this ticket (In-Reply-To/References).");
    }
    if (ids.matched && sender) total = Math.max(total, 0.85);
    if (inc.isContentlessFollowUp && sender && isOnlyLive(t)) {
      total = Math.max(total, 0.85);
      reasons.push(t.status === "resolved" ? "Short follow-up and this is the customer's recently closed ticket (no other open ticket)." : "Short follow-up and this is the customer's only open ticket.");
    } else if (inc.isFollowUp && (subject ?? 0) >= 0.5) {
      total = Math.min(1, total + 0.1);
      reasons.push("Follow-up language with a matching subject.");
    }
    // Same customer, only one open ticket, and the content is strongly about the same thing: a continuation
    // written under a new subject ("Same result on a fresh basket"). Weaker similarity still goes to review.
    if (!headerMatch && !ids.matched && sender && isOnlyLive(t) && (semantic ?? 0) >= 0.7) {
      total = Math.max(total, 0.75);
      reasons.push(t.status === "resolved" ? "Strongly similar content to the customer's recently closed ticket (no other open ticket)." : "Strongly similar content and this is the customer's only open ticket.");
    }
    const specific = (c: string) => c === "bug_report" || c === "refund_request";
    if (!headerMatch && !ids.matched && !inc.isFollowUp && specific(inc.category) && specific(t.category) && inc.category !== t.category) {
      total = Math.max(0, total - 0.15);
      reasons.push(`Different issue type (${inc.category} vs ${t.category}) → penalty.`);
    }
    // A brand-new conversation: not a reply, no shared id, no follow-up wording, unrelated subject.
    // Moderate content similarity alone (common between any two support emails) must not pull it into a thread.
    if (!headerMatch && !ids.matched && !inc.isFollowUp && (subject ?? 0) < 0.2 && (semantic ?? 0) < 0.75) {
      total = Math.max(0, total - 0.15);
      reasons.push("New subject without reply headers, shared ids or follow-up wording → penalty.");
    }
    if (subject != null && subject >= 0.6) reasons.push(`Similar subject (${Math.round(subject * 100)}%).`);
    if (semantic != null && semantic >= 0.5) reasons.push(`Similar content (${semanticMethod}, ${Math.round(semantic * 100)}%).`);
    if (t.status === "resolved") reasons.push("Ticket was resolved recently; a merge reopens it.");

    return { ticketId: t.id, title: t.title, sender, identifier: ids.score, subject, semantic, semanticMethod, total: round(total), blockers, reasons, headerMatch };
  });

  scored.sort((a, b) => b.total - a.total);
  const valid = scored.filter((s) => s.blockers.length === 0);
  const blocked = scored.filter((s) => s.blockers.length > 0);
  const explanation: string[] = [];
  for (const b of blocked.slice(0, 3)) {
    explanation.push(`TKT-${b.ticketId} excluded: ${b.blockers.map((x) => x.replace(/_/g, " ")).join(", ")}.`);
  }

  // A reply (In-Reply-To/References) to a message in a ticket, sent from another address, is never merged
  // automatically: it could be anyone. It is usually the same person writing from a second account, so a human
  // confirms instead of the email silently starting a second ticket. A shared order id alone is not enough:
  // a stranger quoting someone else's order keeps its own ticket and the refund check flags it.
  const otherAddress = blocked.find((b) => b.blockers.length === 1 && b.blockers[0] === "different_customer" && b.headerMatch);
  const bestValid = valid[0] ?? null;
  if (otherAddress && (!bestValid || bestValid.total < cfg.reviewThreshold)) {
    explanation.unshift(
      `Possibly the same conversation as TKT-${otherAddress.ticketId}, sent from a different address (it replies to a message in that ticket) → human review.`,
      ...otherAddress.reasons,
    );
    return { decision: "review", ticketId: otherAddress.ticketId, best: otherAddress, candidates: scored, explanation };
  }

  const best = bestValid;
  if (!best) {
    explanation.unshift("All candidate tickets were blocked by safety rules → new ticket.");
    return { decision: "new", ticketId: null, best: null, candidates: scored, explanation };
  }

  const describe = (c: CandidateScore) =>
    `TKT-${c.ticketId} score ${c.total.toFixed(2)} (sender ${c.sender}, ids ${fmt(c.identifier)}, subject ${fmt(c.subject)}, content ${fmt(c.semantic)}${c.semanticMethod ? ` via ${c.semanticMethod}` : ""}).`;

  // Several open tickets and a content-free "any update?" → a human must choose.
  const runnerUp = valid[1];
  // Only ambiguous when no candidate clearly wins: a strong subject/content match still auto-merges.
  const clearWinner = best.total >= cfg.autoMergeThreshold && (!runnerUp || best.total - runnerUp.total >= 0.15);
  const ambiguousFollowUp =
    inc.isContentlessFollowUp && !best.headerMatch && best.identifier !== 1 && !clearWinner && valid.filter((v) => v.sender && v.total >= cfg.reviewThreshold - 0.15).length >= 2;
  const tooClose = runnerUp && !best.headerMatch && best.total >= cfg.autoMergeThreshold && runnerUp.total >= cfg.autoMergeThreshold && best.total - runnerUp.total < 0.05;

  if (ambiguousFollowUp || tooClose) {
    explanation.unshift(
      ambiguousFollowUp
        ? "Follow-up without details while the customer has several open tickets → human review."
        : "Two tickets match almost equally well → human review.",
      describe(best),
      ...best.reasons,
    );
    if (runnerUp) explanation.push(`Runner-up: ${describe(runnerUp)}`);
    return { decision: "review", ticketId: best.ticketId, best, candidates: scored, explanation };
  }
  if (best.total >= cfg.autoMergeThreshold) {
    explanation.unshift(`Merged into TKT-${best.ticketId}: score ≥ auto-merge threshold ${cfg.autoMergeThreshold}.`, describe(best), ...best.reasons);
    return { decision: "merge", ticketId: best.ticketId, best, candidates: scored, explanation };
  }
  if (best.total >= cfg.reviewThreshold) {
    explanation.unshift(`Possible match TKT-${best.ticketId} (between review ${cfg.reviewThreshold} and auto-merge ${cfg.autoMergeThreshold}) → human review.`, describe(best), ...best.reasons);
    return { decision: "review", ticketId: best.ticketId, best, candidates: scored, explanation };
  }
  explanation.unshift(`Best candidate TKT-${best.ticketId} scored ${best.total.toFixed(2)} < review threshold ${cfg.reviewThreshold} → new ticket (same customer, different issue).`, ...best.reasons);
  return { decision: "new", ticketId: null, best, candidates: scored, explanation };
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const fmt = (n: number | null) => (n == null ? "n/a" : n.toFixed(2));
