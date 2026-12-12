import { z } from "zod";

export const MatchingSettings = z.object({
  weights: z.object({
    sender: z.number().min(0).max(1),
    identifier: z.number().min(0).max(1),
    subject: z.number().min(0).max(1),
    semantic: z.number().min(0).max(1),
  }),
  /** score >= this merges automatically */
  autoMergeThreshold: z.number().min(0).max(1),
  /** score >= this (and below auto) goes to human review */
  reviewThreshold: z.number().min(0).max(1),
  /** a reply to a ticket resolved within this many days reopens it */
  reopenWindowDays: z.number().min(0).max(90),
  /** open tickets older than this (last activity) are not candidates */
  candidateWindowDays: z.number().min(1).max(365),
});

export const EscalationSettings = z.object({
  /** fraction of the SLA window remaining at which a ticket is "approaching breach" */
  atRiskFraction: z.number().min(0.01).max(0.9),
  /** follow-up count that bumps priority by one level */
  followUpBumpCount: z.number().int().min(1).max(20),
});

export const RoutingSettings = z.object({
  highValueRefundAmount: z.number().min(0),
  criticalToSeniorReview: z.boolean(),
});

export const IncidentSettings = z.object({
  windowMinutes: z.number().int().min(5).max(24 * 60),
  minCustomers: z.number().int().min(2).max(100),
  similarityThreshold: z.number().min(0).max(1),
});

export const AiSettings = z.object({
  batchSize: z.number().int().min(1).max(20),
  concurrency: z.number().int().min(1).max(8),
  timeoutMs: z.number().int().min(1000).max(120000),
  /** if every AI provider fails, classify with the deterministic rules engine (clearly labeled) */
  fallbackToRules: z.boolean(),
});

export const DemoSettings = z.object({
  /** added to the real clock; lets the demo fast-forward time to show SLA breaches */
  clockOffsetMs: z.number().int(),
});

export const SettingsSchema = z.object({
  matching: MatchingSettings,
  escalation: EscalationSettings,
  routing: RoutingSettings,
  incidents: IncidentSettings,
  ai: AiSettings,
  demo: DemoSettings,
});
export type Settings = z.infer<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  matching: {
    weights: { sender: 0.25, identifier: 0.3, subject: 0.15, semantic: 0.3 },
    autoMergeThreshold: 0.7,
    reviewThreshold: 0.5,
    reopenWindowDays: 7,
    candidateWindowDays: 30,
  },
  escalation: { atRiskFraction: 0.25, followUpBumpCount: 2 },
  routing: { highValueRefundAmount: 500, criticalToSeniorReview: false },
  incidents: { windowMinutes: 120, minCustomers: 3, similarityThreshold: 0.35 },
  ai: { batchSize: 6, concurrency: 2, timeoutMs: 25000, fallbackToRules: true },
  demo: { clockOffsetMs: 0 },
};
