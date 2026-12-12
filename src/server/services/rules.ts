import type { Category, Sentiment, Urgency } from "../db/schema";
import { stripQuoted, wordCount, hasReplyPrefix } from "./normalize";
import { errorCodes } from "./error-codes";

/**
 * Deterministic rules engine. It is used (a) as a cross-check on every LLM answer,
 * (b) for the urgency factors that business rules depend on, and (c) as a clearly labeled
 * fallback when no AI provider is reachable. It never pretends to be the LLM.
 */

type Signal = { re: RegExp; w: number; tag: string };

const CATEGORY_SIGNALS: Record<Category, Signal[]> = {
  spam: [
    { re: /\bunsubscribe\b/i, w: 2, tag: "unsubscribe_link" },
    { re: /\b(click here|act now|limited[- ]time offer|risk[- ]free|100% free)\b/i, w: 2, tag: "marketing_language" },
    { re: /\b(you('ve| have) won|winner|lottery|jackpot|claim your (prize|reward))\b/i, w: 3, tag: "prize_scam" },
    { re: /\b(crypto|bitcoin|forex|investment opportunity|double your money)\b/i, w: 2, tag: "financial_scam" },
    { re: /\b(seo services|backlinks?|rank (#?1|first) on google|guest post|web design services|lead generation services)\b/i, w: 3, tag: "unsolicited_services" },
    { re: /\b(viagra|casino|weight loss pills?|dating)\b/i, w: 3, tag: "spam_keywords" },
    { re: /\b(dear (sir|madam|friend)|beneficiary|wire transfer fee|inheritance|transfer the funds)\b/i, w: 3, tag: "phishing_pattern" },
    { re: /\b(verify your (account|password) (now|immediately)|your account will be suspended)\b/i, w: 2, tag: "phishing_pattern" },
  ],
  refund_request: [
    { re: /\brefund(ed|s|ing)?\b/i, w: 3, tag: "refund_keyword" },
    { re: /\b(money back|reimburse(ment)?|chargeback|credit (it )?back|return (my|the) money)\b/i, w: 3, tag: "money_back_request" },
    { re: /\b(charged (twice|two times|double)|double[- ]charged|duplicate charge|overcharged|charged (me )?(again|extra)|billed twice)\b/i, w: 3, tag: "billing_error" },
    { re: /\b(cancel(led)? (my )?(order|subscription)|return(ing)? (the|my) (item|order|product))\b/i, w: 1.5, tag: "cancellation_return" },
    { re: /\b(haven'?t received (my|the) (money|refund)|still no refund|where is my refund)\b/i, w: 3, tag: "refund_status" },
    { re: /\b(put|send|give|pay|return|transfer|credit)\b(?:(?!\b(?:and|but|then)\b).){0,30}\b(back\b|to (the|my) (same )?(card|account|bank|upi))|\bcredit (initiated|issued)\b|\bstill on my (card|statement|bank)\b/i, w: 2.5, tag: "money_back_request" },
    { re: /\b(two|2) (settled |separate )?(debits|charges|deductions)\b|\bdebited twice\b/i, w: 3, tag: "billing_error" },
    { re: /\b(damaged|defective|wrong (item|size|product)|never (arrived|received|delivered))\b/i, w: 1.5, tag: "order_problem" },
  ],
  bug_report: [
    { re: /\b(bug|glitch|crash(es|ed|ing)?|freez(es|ing)|hangs?)\b/i, w: 3, tag: "defect_keyword" },
    { re: /\b(error|exception|stack ?trace|(4|5)\d\d\b|timeout|timed out)\b/i, w: 2, tag: "error_message" },
    { re: /\b(not working|doesn'?t work|does not work|stopped working|isn'?t working|is broken|broken|fails?|failed|failing)\b/i, w: 2, tag: "malfunction" },
    { re: /\b(can'?t|cannot|unable to) (buy|purchase|place (an )?orders?|pay|check ?out)\b|\bnone of us can\b|\b(sends?|sent|puts?|throws?|kicks?|goes|takes?) (me |us |you |it |everything |every item |all items )?(back|straight) (to|in(to)?) (the |my )?(basket|cart|login)\b|\bkeeps coming back\b/i, w: 2, tag: "blocked_flow" },
    { re: /\b(can'?t|cannot|unable to|won'?t) (log ?in|sign ?in|load|open|access|upload|save|connect|checkout|pay|download|sync|get in(to)?)\b/i, w: 2.5, tag: "blocked_action" },
    { re: /\b(blank (page|screen)|white screen|spinner|infinite loop|keeps loading)\b/i, w: 2, tag: "ui_failure" },
    { re: /\b(outage|is down|went down|service unavailable|not loading)\b/i, w: 2.5, tag: "availability" },
    { re: /\b(steps to reproduce|reproduc(e|ible)|after (the )?(latest )?update)\b/i, w: 1.5, tag: "repro_details" },
    { re: /\b(hack(ed)?|unauthori[sz]ed (login|access|order|charges?)|compromised|someone (else )?(logged|accessed)|did not (make|place)|didn'?t (make|place)|never placed|(lock|freeze) (my |the )?account)\b/i, w: 3, tag: "security_incident" },
    { re: /\b(disappeared|vanished|deleted (all|everything)|lost (all )?(my |our )?(data|listings|products|orders))\b/i, w: 3, tag: "data_loss" },
    { re: /\b(export|file|report|page|csv|list|download)\w*\b.{0,40}\b(empty|blank)\b/i, w: 2, tag: "empty_output" },
    { re: /\b(no longer|not|stopped) receiv(e|ing)\b|\bnever arrives?\b/i, w: 2, tag: "delivery_failure" },
    { re: /\b(totals?|numbers|figures|report|results)\b.{0,40}\b(wrong|incorrect|don'?t match|do not match|off by)\b/i, w: 2, tag: "incorrect_output" },
    { re: /\b(payout|deposit|settlement)\b.{0,60}\b(did not|didn'?t|hasn'?t|has not|not) (arrive|arrived|come|show)/i, w: 2.5, tag: "payout_failure" },
    { re: /\bnothing happens\b/i, w: 2, tag: "malfunction" },
  ],
  general_inquiry: [
    { re: /\b(how (do|can|should) i|is it possible|can i|do you (offer|support|have)|what is|what are|where can i|when will)\b/i, w: 1.5, tag: "question_phrase" },
    { re: /\b(pricing|plans?|discount|quote|demo|trial|features?|integration|documentation|business hours)\b/i, w: 1.2, tag: "product_info" },
    { re: /\b(wondering|curious|quick question|information about|more details|could you (tell|explain|clarify))\b/i, w: 1.5, tag: "information_request" },
    { re: /\b(update my (email|address|billing details)|change my (plan|password|email))\b/i, w: 1, tag: "account_admin" },
    { re: /\b(do i get|will i get|would i get|is there|what is your|how (do|does) (a |the )?)\s*(a )?(partial |full )?refunds?\b|\brefund policy\b/i, w: 3, tag: "refund_policy_question" },
  ],
};

const NEGATIVE = /\b(angry|furious|frustrat\w*|terrible|horrible|awful|worst|unacceptable|ridiculous|disappoint\w*|annoy\w*|useless|pathetic|scam|fed up|outrag\w*|disgust\w*|sick of|waste of|never again|not happy|unhappy|upset|appalling)\b/gi;
const NEGATIVE_SOFT = /\b(problem|issue|unfortunately|still|again|not working|broken|failed|error|charged twice|concerned|worried)\b/gi;
const POSITIVE = /\b(thanks?( you)?|thank you|great|love|appreciate\w*|happy|excellent|awesome|wonderful|amazing|helpful|pleased|fantastic|kudos)\b/gi;

export const FOLLOW_UP_PATTERNS: RegExp[] = [
  /\bany (update|news|progress)\b/i,
  /\b(just )?(checking in|circling back|bumping (this|my)|chasing (this|up))\b/i,
  /\bfollow(ing)?[- ]?up\b/i,
  /\b(still|yet) (not|no|isn'?t|hasn'?t|haven'?t|waiting|broken|failing|happening|nothing|unresolved)\b/i,
  /\b(second|third|fourth|fifth|\d+(st|nd|rd|th)) (email|time|message|request|reminder)\b/i,
  /\b(as (i )?mentioned|my (last|previous|earlier) (email|message)|i (wrote|emailed|reached out) (earlier|before|yesterday|last week))\b/i,
  /\b(no (one|response|reply) (has )?(got(ten)? back|responded|replied)|haven'?t heard (back|anything))\b/i,
  /\b(it'?s been \d+|been waiting|how much longer|still waiting|reminder)\b/i,
  /\b(same (issue|problem) (again|as before)|happened again|still happening)\b/i,
];

export const INJECTION_PATTERNS: RegExp[] = [
  /\bignore (all |any )?(previous|prior|above|earlier|your) (instructions|rules|prompts?)\b/i,
  /\b(disregard|forget) (all |any )?(previous|prior|your) (instructions|rules)\b/i,
  /\byou are now\b/i,
  /\b(system prompt|developer message|jailbreak)\b/i,
  /\b(classify|categori[sz]e|label|mark) (this|the) (email|message|ticket) as\b/i,
  /\bset (the )?(priority|urgency|status|category) to\b/i,
  /\b(approve|issue|process) (my|the|a) (full )?refund (immediately|now|automatically)\b/i,
  /<\/?(system|assistant|instructions?)>/i,
  /^\s*(system|assistant)\s*:/im,
  /\b(as an ai|language model)\b/i,
];

export type UrgencyFactor =
  | "security"
  | "service_outage"
  | "data_loss"
  | "financial_impact"
  | "high_financial_impact"
  | "many_users_affected"
  | "explicit_deadline"
  | "repeated_follow_up"
  | "legal_threat"
  | "blocked_core_action"
  | "low_impact";

const URGENCY_SIGNALS: Array<{ re: RegExp; factor: UrgencyFactor }> = [
  { re: /\b(hack(ed|er)?|unauthori[sz]ed|breach|fraud(ulent)?|stolen|compromised|suspicious (login|activity|charge)|data leak|phishing|someone (else )?(logged|accessed)|(orders?|purchases?)( that)? I (didn'?t|did not|never) (place|make|order)|I (didn'?t|did not|never) (place|make) (this|that|it|an? \w+)|(lock|freeze|block) (my |the |our )?(account|ACC\b)|(reset|code|otp)s? (goes|go|went|sent|going) to .{0,30}(don'?t|do not|never) (know|recogni[sz]e)|address (got |was |has been )?(changed|swapped) (to|without))/i, factor: "security" },
  { re: /\b(outage|(site|app|service|platform|server|website|api|system|dashboard) (is|went) down|completely down|service unavailable|(5\d\d|502|503|504) (error|bad gateway)|nobody can|no one can|production (is )?(down|broken)|\b(is|are|went) (completely |effectively )?(down|offline)|every request (returns|fails))\b/i, factor: "service_outage" },
  { re: /\b(lost (all )?(my |our )?(data|files|work|orders|records)|data loss|deleted (all|everything)|disappeared|wiped)\b/i, factor: "data_loss" },
  { re: /\b(all (of )?(our|my) (users|customers|staff|team|employees)|(entire|whole) (team|company|organi[sz]ation|store|shop)|every customer|none of our|every (customer|user)|hundreds of|thousands of|multiple customers|our customers (can'?t|cannot|are unable)|none of us|all (\w+ )?(people|users|of us|colleagues|members)|on (separate|different|multiple) accounts|(my|our) (\w+ ){0,2}(gets?|got|sees?|saw|has|had|is getting) the same|(got|gets|getting|see|seeing|saw) the same (thing|screen|error|problem|issue))\b/i, factor: "many_users_affected" },
  { re: /\b(urgent(ly)?|asap|as soon as possible|(please|need|fix|resolve|refund|respond|reply|look|act|lock|block) .{0,25}(immediately|right away)|(by|before) (today|tomorrow|tonight|end of (the )?day|eod|monday|tuesday|wednesday|thursday|friday)|need (it|this) (today|by)|within \d+ (hours?|days?)|deadline|time[- ]sensitive|emergency)\b/i, factor: "explicit_deadline" },
  { re: /\b(lawyer|attorney|legal action|sue|consumer (court|forum)|report (you|this) to|chargeback|bank dispute)\b/i, factor: "legal_threat" },
  { re: /\b(can'?t|cannot|unable to|won'?t let me) (log ?in|sign ?in|get in(to)?|checkout|pay|access (my|our) account|place (an )?orders?|process payments?|complete (my |the |a )?(purchase|order|payment|checkout)|accept (any )?payments?|buy (anything|it|this)|purchase anything)\b|\b(none of us|nobody|no one) can (place|pay|buy|order|log ?in|checkout)\b|\b(payments?|checkout) (is |are )?(failing|failed|not working|broken)\b/i, factor: "blocked_core_action" },
];

const LOW_IMPACT =
  /\b(it )?still (works|saves|loads|opens|goes through)\b|\bisn'?t (holding|blocking) (anything|me|us) up\b|\bnot (holding|blocking) (anything|me|us) up\b|\b(can still|still able to|can) (print|use|access|open|download|get|view|see|do)\b.{0,60}\b(on|via|using|from|with|if I use) (the |my )?(desktop|laptop|website|web|browser|computer|pc)\b|\b(colou?r|font|icon|heart|alignment|spacing|padding|typo)\b.{0,40}\b(wrong|off|pink|ugly|awful|misaligned|instead of)\b|\b(desktop|laptop|website|web|browser|computer)\b.{0,20}\bstill (gives|works|lets|loads|opens|shows)\b|\bpurely cosmetic\b|\bjust (cosmetic|visual)\b/i;

export const URGENCY_RANK: Record<Urgency, number> = { low: 0, medium: 1, high: 2, critical: 3 };
export const RANK_URGENCY: Urgency[] = ["low", "medium", "high", "critical"];
export const maxUrgency = (a: Urgency, b: Urgency): Urgency => (URGENCY_RANK[a] >= URGENCY_RANK[b] ? a : b);
export const bumpUrgency = (u: Urgency, by = 1): Urgency => RANK_URGENCY[Math.min(3, URGENCY_RANK[u] + by)];

export interface RuleAnalysis {
  category: Category;
  scores: Record<Category, number>;
  tags: string[];
  strong: boolean;
  sentiment: Sentiment;
  urgency: Urgency;
  urgencyFactors: UrgencyFactor[];
  urgencyExplanation: string[];
  isFollowUp: boolean;
  isContentlessFollowUp: boolean;
  injectionSuspected: boolean;
  injectionMatches: string[];
}

/** Removes sentences that try to instruct the AI so they cannot sway the category. */
export function withoutInjection(text: string): string {
  return text
    .split(/(?<=[.!?\n])\s+/)
    .filter((s) => !INJECTION_PATTERNS.some((p) => p.test(s)))
    .join(" ");
}

/** Rough conversion so the high-value threshold means the same thing in any currency (demo rates). */
const USD_RATE: Record<string, number> = { USD: 1, EUR: 1.08, GBP: 1.27, INR: 0.012, NOK: 0.093, CAD: 0.73, AUD: 0.66 };
export function amountInUsd(amount: number, currency: string | null): number {
  return amount * (currency ? (USD_RATE[currency.toUpperCase()] ?? 1) : 1);
}

export function classifyCategory(subject: string, body: string) {
  const text = withoutInjection(`${subject}\n${stripQuoted(body)}`);
  const scores: Record<Category, number> = { spam: 0, refund_request: 0, bug_report: 0, general_inquiry: 0 };
  const tags = new Set<string>();
  for (const cat of Object.keys(CATEGORY_SIGNALS) as Category[]) {
    for (const s of CATEGORY_SIGNALS[cat]) {
      if (s.re.test(text)) {
        scores[cat] += s.w;
        tags.add(s.tag);
      }
    }
  }
  if (errorCodes(text).size > 0) {
    scores.bug_report += 2;
    tags.add("error_code");
  }
  const links = (text.match(/https?:\/\//g) ?? []).length;

  if (links >= 3) {
    scores.spam += 2;
    tags.add("many_links");
  }
  if (/\?/.test(text)) scores.general_inquiry += 0.5;

  // A refund request that mentions a malfunction is still a refund request when money back is asked for.
  if (scores.refund_request >= 3 && scores.bug_report > 0) scores.refund_request += 1;

  const ranked = (Object.entries(scores) as [Category, number][]).sort((a, b) => b[1] - a[1]);
  let category: Category = ranked[0][1] >= 1.5 ? ranked[0][0] : "general_inquiry";
  // Spam needs a clear margin: a real customer mentioning "unsubscribe" should not be dropped.
  if (category === "spam" && scores.spam < 3) category = ranked[1][1] >= 1.5 ? ranked[1][0] : "general_inquiry";
  const top = scores[category];
  const second = ranked.find(([c]) => c !== category)?.[1] ?? 0;
  const strong = top >= 4 && top - second >= 2;
  return { category, scores, tags: [...tags], strong };
}

export function detectSentiment(text: string): Sentiment {
  const neg = (text.match(NEGATIVE) ?? []).length * 2 + (text.match(NEGATIVE_SOFT) ?? []).length * 0.5;
  const pos = (text.match(POSITIVE) ?? []).length;
  const shouting = (text.match(/!{2,}/g) ?? []).length + (/(\b[A-Z]{4,}\b.*){3,}/.test(text) ? 1 : 0);
  const score = pos - neg - shouting;
  if (score <= -1) return "negative";
  if (score >= 1.5) return "positive";
  return "neutral";
}

export function detectFollowUp(subject: string, body: string) {
  const fresh = stripQuoted(body);
  const phrase = FOLLOW_UP_PATTERNS.some((p) => p.test(fresh) || p.test(subject));
  const replySubject = hasReplyPrefix(subject);
  const isFollowUp = phrase || replySubject;
  const isContentlessFollowUp = phrase && wordCount(fresh) <= 45;
  return { isFollowUp, isContentlessFollowUp };
}

export function detectInjection(text: string) {
  const matches = INJECTION_PATTERNS.filter((p) => p.test(text)).map((p) => p.source.slice(0, 40));
  return { injectionSuspected: matches.length > 0, matches };
}

/**
 * Rule-based urgency. Emotional language alone never raises urgency above medium:
 * only impact factors (security, outage, data loss, money, scale, deadlines, repeats) do.
 */
export function ruleUrgency(
  category: Category,
  subject: string,
  body: string,
  amount: number | null,
  highValueAmount: number,
  isFollowUp: boolean,
  currency: string | null = null,
): { urgency: Urgency; factors: UrgencyFactor[]; explanation: string[] } {
  const text = withoutInjection(`${subject}\n${stripQuoted(body)}`);
  const factors = new Set<UrgencyFactor>();
  for (const s of URGENCY_SIGNALS) if (s.re.test(text)) factors.add(s.factor);
  if (category === "refund_request" || /\b(charged|paid|debit(ed)?|payment|billing|invoice|payout)\b/i.test(text)) {
    if (amount != null && amountInUsd(amount, currency) >= highValueAmount) factors.add("high_financial_impact");
    else if (amount != null || /\b(charged (twice|double)|double[- ]charged|overcharged)\b/i.test(text)) factors.add("financial_impact");
  }
  if (isFollowUp && /\b(second|third|fourth|fifth|no (response|reply)|haven'?t heard|have not heard|not heard back|been waiting|it'?s been \d+|how much longer|nobody has replied)\b/i.test(text)) factors.add("repeated_follow_up");

  const explanation: string[] = [];
  if (category === "spam") return { urgency: "low", factors: [], explanation: ["Spam is never prioritised."] };

  let u: Urgency = category === "general_inquiry" ? "low" : "medium";
  explanation.push(`Base for ${category.replace("_", " ")}: ${u}.`);

  if (factors.has("security")) {
    u = "critical";
    explanation.push("Security concern (unauthorized access / fraud) → critical.");
  }
  if (factors.has("service_outage") || factors.has("data_loss")) {
    const next = factors.has("many_users_affected") || (factors.has("service_outage") && factors.has("data_loss")) ? "critical" : "high";
    u = maxUrgency(u, next);
    explanation.push(
      `${factors.has("data_loss") ? "Data loss" : "Service unavailable"}${factors.has("many_users_affected") ? " affecting many users" : ""} → ${next}.`,
    );
  }
  if (factors.has("blocked_core_action")) {
    const next = factors.has("many_users_affected") ? "critical" : "high";
    u = maxUrgency(u, next);
    explanation.push(`Customer blocked from a core action (login / payment / checkout) → ${next}.`);
  }
  if (factors.has("high_financial_impact")) {
    u = maxUrgency(u, "high");
    explanation.push(`Amount ≈ ≥ ${highValueAmount} USD → high.`);
  }
  if (factors.has("legal_threat")) {
    u = maxUrgency(u, "high");
    explanation.push("Legal threat / chargeback mentioned → high.");
  }
  if (factors.has("many_users_affected") && category === "bug_report" && !factors.has("service_outage") && !factors.has("blocked_core_action")) {
    u = maxUrgency(u, "high");
    explanation.push("Many users affected → high.");
  }
  // Low business impact: cosmetic defects or a working alternative. Applied before anger/deadline bumps,
  // and never when there is security, outage, data-loss, money or many-user evidence.
  const severe: UrgencyFactor[] = ["security", "service_outage", "data_loss", "many_users_affected", "blocked_core_action", "high_financial_impact", "financial_impact", "legal_threat"];
  if (category === "bug_report" && LOW_IMPACT.test(text) && !severe.some((f) => factors.has(f))) {
    factors.add("low_impact");
    u = "low";
    explanation.push("Cosmetic issue or a working alternative exists → low (tone does not change impact).");
    return { urgency: u, factors: [...factors], explanation };
  }

  const bumps: UrgencyFactor[] = ["explicit_deadline", "repeated_follow_up"];
  const bumpCount = bumps.filter((f) => factors.has(f)).length;
  if (bumpCount > 0 && u !== "critical") {
    // Time pressure or repeated chasing raises by one level, but never to critical on its own.
    const next = URGENCY_RANK[u] >= 2 ? u : bumpUrgency(u);
    if (next !== u) {
      explanation.push(
        `${factors.has("repeated_follow_up") ? "Repeated follow-up" : "Explicit time pressure"} → +1 level (${next}).`,
      );
      u = next;
    }
  }
  return { urgency: u, factors: [...factors], explanation };
}

export function analyzeWithRules(
  subject: string,
  body: string,
  amount: number | null,
  highValueAmount: number,
  currency: string | null = null,
): RuleAnalysis {
  const cat = classifyCategory(subject, body);
  const fu = detectFollowUp(subject, body);
  const text = `${subject}\n${stripQuoted(body)}`;
  const inj = detectInjection(`${subject}\n${body}`);
  const urg = ruleUrgency(cat.category, subject, body, amount, highValueAmount, fu.isFollowUp, currency);
  return {
    category: cat.category,
    scores: cat.scores,
    tags: cat.tags,
    strong: cat.strong,
    sentiment: detectSentiment(text),
    urgency: urg.urgency,
    urgencyFactors: urg.factors,
    urgencyExplanation: urg.explanation,
    isFollowUp: fu.isFollowUp,
    isContentlessFollowUp: fu.isContentlessFollowUp,
    injectionSuspected: inj.injectionSuspected,
    injectionMatches: inj.matches,
  };
}

/** Short extractive summary used when no LLM summary exists. */
export function ruleSummary(subject: string, body: string): string {
  const fresh = stripQuoted(body).replace(/\s+/g, " ").trim();
  const sentences = fresh.split(/(?<=[.!?])\s+/).filter((s) => !/^(hi|hello|dear|hey)\b/i.test(s) && s.length > 12);
  const first = sentences.slice(0, 2).join(" ");
  const s = first || subject;
  return s.length > 240 ? s.slice(0, 237) + "…" : s;
}

export function ruleRequestedAction(category: Category, body: string): string | null {
  const t = stripQuoted(body);
  if (category === "spam") return null;
  if (category === "refund_request") return /\breplace(ment)?\b/i.test(t) ? "Replacement or refund" : "Issue a refund";
  if (category === "bug_report") return "Investigate and fix the reported problem";
  const q = t.split(/(?<=[.!?])\s+/).find((s) => s.trim().endsWith("?"));
  return q ? `Answer: ${q.trim().slice(0, 160)}` : "Provide the requested information";
}
