import type { Category, Sentiment, Urgency } from "../db/schema";
import type { AiEmailAnalysis } from "../ai/schema";
import { mergeIdentifiers, type ExtractedId, type Extraction } from "./extract";
import { URGENCY_RANK, RANK_URGENCY, analyzeWithRules, ruleRequestedAction, ruleSummary, ruleUrgency, type RuleAnalysis } from "./rules";

export interface CombinedAnalysis {
  category: Category;
  categorySource: "llm" | "rules" | "llm_rules_agree" | "rules_override";
  reasoningTags: string[];
  reasoning: string;
  sentiment: Sentiment;
  llmUrgency: Urgency | null;
  ruleUrgency: Urgency;
  finalUrgency: Urgency;
  urgencyFactors: string[];
  urgencyExplanation: string[];
  summary: string;
  requestedAction: string | null;
  product: string | null;
  amount: number | null;
  currency: string | null;
  ids: ExtractedId[];
  isFollowUp: boolean;
  isContentlessFollowUp: boolean;
  injectionSuspected: boolean;
  rules: RuleAnalysis;
}

/**
 * Combines the LLM's language understanding with deterministic rules.
 * The LLM proposes; TypeScript decides. Business-relevant fields (urgency floor, identifiers,
 * amounts) are anchored in the rules so a confused or manipulated model cannot distort them.
 */
export function combineAnalysis(
  subject: string,
  body: string,
  extraction: Extraction,
  ai: AiEmailAnalysis | null,
  highValueAmount: number,
): CombinedAnalysis {
  const rules = analyzeWithRules(subject, body, extraction.amount, highValueAmount, extraction.currency);
  const injection = rules.injectionSuspected || (ai?.injection_suspected ?? false);

  // ---- category ----
  let category: Category = rules.category;
  let categorySource: CombinedAnalysis["categorySource"] = "rules";
  const ruleScore = rules.scores[rules.category];
  if (ai) {
    if (ai.category === rules.category) categorySource = "llm_rules_agree";
    else if (injection && ruleScore >= 1.5) categorySource = "rules_override"; // email tried to steer the model: trust evidence, not the model
    else if (ai.category === "spam" && rules.category !== "spam" && ruleScore >= 3) categorySource = "rules_override"; // never drop a clear customer request as spam
    else {
      category = ai.category;
      categorySource = "llm";
    }
    if (categorySource === "llm_rules_agree") category = ai.category;
  }

  // ---- amount (regex first; LLM amount only if that number literally appears) ----
  let amount = extraction.amount;
  let currency = extraction.currency;
  if (amount == null && ai?.amount != null && `${subject} ${body}`.replace(/,/g, "").includes(String(ai.amount))) {
    amount = ai.amount;
    currency = ai.currency;
  }

  // ---- urgency: rules give the floor, the LLM may raise by at most one level ----
  const ru = ruleUrgency(category, subject, body, amount, highValueAmount, rules.isFollowUp || (ai?.is_follow_up ?? false), currency);
  const explanation = [...ru.explanation];
  let final: Urgency = ru.urgency;
  let llmUrgency: Urgency | null = ai?.urgency ?? null;
  if (category === "spam") {
    final = "low";
  } else if (llmUrgency && injection) {
    explanation.push(`LLM urgency (${llmUrgency}) ignored: email contains instructions aimed at the AI.`);
  } else if (llmUrgency && URGENCY_RANK[llmUrgency] > URGENCY_RANK[final]) {
    const capped = RANK_URGENCY[Math.min(URGENCY_RANK[llmUrgency], URGENCY_RANK[final] + 1)];
    explanation.push(
      capped === llmUrgency
        ? `LLM assessed ${llmUrgency} from context → raised to ${capped}.`
        : `LLM assessed ${llmUrgency}; capped at ${capped} (max +1 level over rule evidence).`,
    );
    final = capped;
  } else if (llmUrgency && URGENCY_RANK[llmUrgency] < URGENCY_RANK[final]) {
    explanation.push(`LLM suggested ${llmUrgency}; kept ${final} because rule evidence requires it.`);
  }
  if (!ai) llmUrgency = null;

  const factors = [...new Set([...ru.factors, ...(ai && !injection ? ai.urgency_factors : [])])].filter((f) => f && f !== "none");

  const ids = ai ? mergeIdentifiers(extraction.ids, ai, `${subject}\n${body}`) : extraction.ids;

  const reasoning = ai
    ? ai.reasoning + (categorySource === "rules_override" ? ` [Rules override: kept ${category} — ${injection ? "prompt-injection attempt detected" : "strong rule evidence"}.]` : "")
    : `Rules engine: matched ${rules.tags.length ? rules.tags.join(", ") : "no strong signals"} (scores ${Object.entries(rules.scores)
        .map(([k, v]) => `${k} ${v}`)
        .join(", ")}).`;

  return {
    category,
    categorySource,
    reasoningTags: ai && categorySource !== "rules_override" ? ai.reasoning_tags : rules.tags,
    reasoning,
    sentiment: ai?.sentiment ?? rules.sentiment,
    llmUrgency,
    ruleUrgency: ru.urgency,
    finalUrgency: final,
    urgencyFactors: factors,
    urgencyExplanation: explanation,
    summary: ai?.summary ?? ruleSummary(subject, body),
    requestedAction: category === "spam" ? null : (ai?.requested_action ?? ruleRequestedAction(category, body)),
    product: ai?.product ?? null,
    amount,
    currency,
    ids,
    isFollowUp: rules.isFollowUp || (ai?.is_follow_up ?? false),
    isContentlessFollowUp: rules.isContentlessFollowUp,
    injectionSuspected: injection,
    rules,
  };
}
