import { z } from "zod";
import { CATEGORIES, SENTIMENTS, URGENCIES } from "../db/schema";

const nullableString = z
  .union([z.string(), z.null()])
  .transform((v) => (v == null || v.trim() === "" || /^(null|n\/a|none|unknown)$/i.test(v.trim()) ? null : v.trim()));

const idList = z
  .union([z.array(z.union([z.string(), z.number()])), z.null()])
  .transform((v) => (v ?? []).map(String).filter(Boolean))
  .default([]);

/** Contract every LLM provider must satisfy. Anything else is rejected, never coerced into a guess. */
export const AiEmailAnalysis = z.object({
  category: z.enum(CATEGORIES),
  reasoning_tags: z.array(z.string().max(48)).max(8).default([]),
  reasoning: z.string().max(600).default(""), // display text only; never drives decisions
  sentiment: z.enum(SENTIMENTS),
  urgency: z.enum(URGENCIES),
  urgency_factors: z.array(z.string().max(48)).max(10).default([]),
  summary: z.string().min(1).max(400),
  requested_action: nullableString.default(null),
  product: nullableString.default(null),
  order_ids: idList,
  account_ids: idList,
  transaction_ids: idList,
  amount: z.union([z.number(), z.null()]).default(null),
  currency: nullableString.default(null),
  is_follow_up: z.boolean().default(false),
  injection_suspected: z.boolean().default(false),
});
export type AiEmailAnalysis = z.infer<typeof AiEmailAnalysis>;

export const AiBatchResponse = z.object({
  results: z.array(z.object({ ref: z.union([z.string(), z.number()]).transform(String) }).passthrough()),
});

/** JSON schema handed to Gemini's structured-output mode (OpenAPI subset). */
export const GEMINI_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    results: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          ref: { type: "STRING" },
          category: { type: "STRING", enum: [...CATEGORIES] },
          reasoning_tags: { type: "ARRAY", items: { type: "STRING" } },
          reasoning: { type: "STRING" },
          sentiment: { type: "STRING", enum: [...SENTIMENTS] },
          urgency: { type: "STRING", enum: [...URGENCIES] },
          urgency_factors: { type: "ARRAY", items: { type: "STRING" } },
          summary: { type: "STRING" },
          requested_action: { type: "STRING", nullable: true },
          product: { type: "STRING", nullable: true },
          order_ids: { type: "ARRAY", items: { type: "STRING" } },
          account_ids: { type: "ARRAY", items: { type: "STRING" } },
          transaction_ids: { type: "ARRAY", items: { type: "STRING" } },
          amount: { type: "NUMBER", nullable: true },
          currency: { type: "STRING", nullable: true },
          is_follow_up: { type: "BOOLEAN" },
          injection_suspected: { type: "BOOLEAN" },
        },
        required: [
          "ref",
          "category",
          "reasoning_tags",
          "reasoning",
          "sentiment",
          "urgency",
          "urgency_factors",
          "summary",
          "requested_action",
          "order_ids",
          "account_ids",
          "transaction_ids",
          "amount",
          "is_follow_up",
          "injection_suspected",
        ],
      },
    },
  },
  required: ["results"],
} as const;
