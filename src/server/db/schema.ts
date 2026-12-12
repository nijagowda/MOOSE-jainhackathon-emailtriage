import { sqliteTable, integer, text, real, blob, index, uniqueIndex } from "drizzle-orm/sqlite-core";

/** All timestamps are epoch milliseconds (absolute), never browser countdown state. */
const ts = (name: string) => integer(name, { mode: "timestamp_ms" });

export const CATEGORIES = ["bug_report", "refund_request", "general_inquiry", "spam"] as const;
export const TICKET_CATEGORIES = ["bug_report", "refund_request", "general_inquiry"] as const;
export const URGENCIES = ["critical", "high", "medium", "low"] as const;
export const SENTIMENTS = ["positive", "neutral", "negative"] as const;
export const STATUSES = ["new", "draft_ready", "ticket_created", "resolved"] as const;
export const DEPARTMENTS = ["engineering", "finance", "support", "senior_review", "operations"] as const;
export const EMAIL_STATUSES = ["pending", "processing", "processed", "needs_review", "failed"] as const;
export const SOURCES = ["paste", "csv", "json", "sample", "mcp"] as const;
export const PROVIDERS = ["gemini", "groq", "rules"] as const;
export const MATCH_DECISIONS = [
  "auto_merged",
  "new_ticket",
  "needs_review",
  "review_merged",
  "review_new_ticket",
  "skipped_spam",
] as const;

export type Category = (typeof CATEGORIES)[number];
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];
export type Urgency = (typeof URGENCIES)[number];
export type Sentiment = (typeof SENTIMENTS)[number];
export type TicketStatus = (typeof STATUSES)[number];
export type Department = (typeof DEPARTMENTS)[number];
export type EmailStatus = (typeof EMAIL_STATUSES)[number];
export type IngestSource = (typeof SOURCES)[number];
export type Provider = (typeof PROVIDERS)[number];
export type MatchDecision = (typeof MATCH_DECISIONS)[number];

export const customers = sqliteTable("customers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull().unique(),
  name: text("name"),
  createdAt: ts("created_at").notNull(),
});

export const incidents = sqliteTable("incidents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  severity: text("severity", { enum: URGENCIES }).notNull(),
  status: text("status", { enum: ["open", "resolved"] }).notNull().default("open"),
  suggestedInvestigation: text("suggested_investigation").notNull(),
  firstReportedAt: ts("first_reported_at").notNull(),
  lastReportedAt: ts("last_reported_at").notNull(),
  createdAt: ts("created_at").notNull(),
});

export const slaPolicies = sqliteTable("sla_policies", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  /** null = applies to any category */
  category: text("category", { enum: TICKET_CATEGORIES }),
  /** null = applies to any urgency */
  urgency: text("urgency", { enum: URGENCIES }),
  resolutionMinutes: integer("resolution_minutes").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
});

export const tickets = sqliteTable(
  "tickets",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    category: text("category", { enum: TICKET_CATEGORIES }).notNull(),
    sentiment: text("sentiment", { enum: SENTIMENTS }).notNull(),
    baseUrgency: text("base_urgency", { enum: URGENCIES }).notNull(),
    effectivePriority: text("effective_priority", { enum: URGENCIES }).notNull(),
    priorityReasons: text("priority_reasons", { mode: "json" }).$type<string[]>().notNull(),
    status: text("status", { enum: STATUSES }).notNull().default("new"),
    department: text("department", { enum: DEPARTMENTS }),
    routingReason: text("routing_reason"),
    followUpCount: integer("follow_up_count").notNull().default(0),
    /** 0 = none, 1 = approaching breach, 2 = breached */
    escalationLevel: integer("escalation_level").notNull().default(0),
    slaPolicyId: integer("sla_policy_id").references(() => slaPolicies.id),
    slaPolicyName: text("sla_policy_name").notNull(),
    slaDeadline: ts("sla_deadline").notNull(),
    incidentId: integer("incident_id").references(() => incidents.id),
    /** Set when autopilot asked the customer a question; cleared when they write back. Drives nudges and auto-close. */
    awaitingCustomerSince: ts("awaiting_customer_since"),
    nudgedAt: ts("nudged_at"),
    createdAt: ts("created_at").notNull(),
    lastActivityAt: ts("last_activity_at").notNull(),
    resolvedAt: ts("resolved_at"),
  },
  (t) => [
    index("tickets_customer_status_idx").on(t.customerId, t.status),
    index("tickets_status_deadline_idx").on(t.status, t.slaDeadline),
    index("tickets_incident_idx").on(t.incidentId),
  ],
);

export const emails = sqliteTable(
  "emails",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    messageId: text("message_id").unique(),
    contentHash: text("content_hash").notNull().unique(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    ticketId: integer("ticket_id").references(() => tickets.id),
    fromName: text("from_name"),
    fromEmail: text("from_email").notNull(),
    subject: text("subject").notNull(),
    normalizedSubject: text("normalized_subject").notNull(),
    body: text("body").notNull(),
    /** "html" when the email arrived as HTML: `body` then holds the converted text and `bodyHtml` the original. */
    bodyFormat: text("body_format", { enum: ["text", "html"] }).notNull().default("text"),
    bodyHtml: text("body_html"),
    /** Text that was visually hidden in the HTML (removed before analysis, kept for audit). */
    hiddenText: text("hidden_text"),
    inReplyTo: text("in_reply_to"),
    references: text("references"),
    receivedAt: ts("received_at").notNull(),
    source: text("source", { enum: SOURCES }).notNull(),
    status: text("status", { enum: EMAIL_STATUSES }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    index("emails_customer_idx").on(t.customerId),
    index("emails_ticket_idx").on(t.ticketId),
    index("emails_status_idx").on(t.status, t.receivedAt),
    index("emails_norm_subject_idx").on(t.normalizedSubject),
  ],
);

/** Exact duplicates never get an emails row; each suppressed attempt is recorded here. */
export const duplicateSuppressions = sqliteTable("duplicate_suppressions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  originalEmailId: integer("original_email_id")
    .notNull()
    .references(() => emails.id, { onDelete: "cascade" }),
  matchedOn: text("matched_on", { enum: ["message_id", "content_hash"] }).notNull(),
  attemptedMessageId: text("attempted_message_id"),
  source: text("source", { enum: SOURCES }).notNull(),
  attemptedAt: ts("attempted_at").notNull(),
});

export const emailAnalyses = sqliteTable("email_analyses", {
  emailId: integer("email_id")
    .primaryKey()
    .references(() => emails.id, { onDelete: "cascade" }),
  category: text("category", { enum: CATEGORIES }).notNull(),
  categorySource: text("category_source", {
    enum: ["llm", "rules", "llm_rules_agree", "rules_override"],
  }).notNull(),
  reasoningTags: text("reasoning_tags", { mode: "json" }).$type<string[]>().notNull(),
  reasoning: text("reasoning").notNull(),
  sentiment: text("sentiment", { enum: SENTIMENTS }).notNull(),
  llmUrgency: text("llm_urgency", { enum: URGENCIES }),
  ruleUrgency: text("rule_urgency", { enum: URGENCIES }).notNull(),
  finalUrgency: text("final_urgency", { enum: URGENCIES }).notNull(),
  urgencyFactors: text("urgency_factors", { mode: "json" }).$type<string[]>().notNull(),
  urgencyExplanation: text("urgency_explanation", { mode: "json" }).$type<string[]>().notNull(),
  summary: text("summary").notNull(),
  requestedAction: text("requested_action"),
  product: text("product"),
  amount: real("amount"),
  currency: text("currency"),
  isFollowUp: integer("is_follow_up", { mode: "boolean" }).notNull(),
  injectionSuspected: integer("injection_suspected", { mode: "boolean" }).notNull().default(false),
  /** 0–1, computed in code from how strongly the AI and the rules agree. Autopilot acts alone only above a threshold. */
  confidence: real("confidence"),
  provider: text("provider", { enum: PROVIDERS }).notNull(),
  model: text("model"),
  latencyMs: integer("latency_ms"),
  aiError: text("ai_error"),
  createdAt: ts("created_at").notNull(),
});

export const emailIdentifiers = sqliteTable(
  "email_identifiers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    emailId: integer("email_id")
      .notNull()
      .references(() => emails.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["order", "account", "transaction"] }).notNull(),
    /** canonical form used for matching */
    value: text("value").notNull(),
    /** as written in the email */
    raw: text("raw").notNull(),
    source: text("source", { enum: ["regex", "llm"] }).notNull(),
  },
  (t) => [
    index("identifiers_lookup_idx").on(t.kind, t.value),
    uniqueIndex("identifiers_unique").on(t.emailId, t.kind, t.value),
  ],
);

export const embeddings = sqliteTable("embeddings", {
  emailId: integer("email_id")
    .primaryKey()
    .references(() => emails.id, { onDelete: "cascade" }),
  model: text("model").notNull(),
  dims: integer("dims").notNull(),
  vector: blob("vector", { mode: "buffer" }).notNull(),
});

export const threadMatches = sqliteTable(
  "thread_matches",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    emailId: integer("email_id")
      .notNull()
      .references(() => emails.id, { onDelete: "cascade" }),
    candidateTicketId: integer("candidate_ticket_id").references(() => tickets.id),
    decision: text("decision", { enum: MATCH_DECISIONS }).notNull(),
    totalScore: real("total_score"),
    senderScore: real("sender_score"),
    identifierScore: real("identifier_score"),
    subjectScore: real("subject_score"),
    semanticScore: real("semantic_score"),
    semanticMethod: text("semantic_method"),
    blockers: text("blockers", { mode: "json" }).$type<string[]>().notNull(),
    explanation: text("explanation", { mode: "json" }).$type<string[]>().notNull(),
    candidates: text("candidates", { mode: "json" }).$type<unknown[]>().notNull(),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [index("matches_email_idx").on(t.emailId)],
);

export const replyDrafts = sqliteTable(
  "reply_drafts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ticketId: integer("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    source: text("source", { enum: ["ai", "template", "human"] }).notNull(),
    provider: text("provider"),
    warnings: text("warnings", { mode: "json" }).$type<string[]>().notNull(),
    version: integer("version").notNull(),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [uniqueIndex("drafts_ticket_version").on(t.ticketId, t.version)],
);

export const activityLogs = sqliteTable(
  "activity_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ticketId: integer("ticket_id").references(() => tickets.id, { onDelete: "cascade" }),
    emailId: integer("email_id").references(() => emails.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    actor: text("actor", { enum: ["system", "ai", "user"] }).notNull(),
    message: text("message").notNull(),
    meta: text("meta", { mode: "json" }),
    /** Unique key makes side-effecting operations (escalations) idempotent. */
    idempotencyKey: text("idempotency_key").unique(),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [index("activity_ticket_idx").on(t.ticketId, t.createdAt), index("activity_created_idx").on(t.createdAt)],
);

/** Short timeline of what happened to bugs handed to the Operations team ("Recent updates"). */
export const opsUpdates = sqliteTable(
  "ops_updates",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    incidentId: integer("incident_id").references(() => incidents.id, { onDelete: "cascade" }),
    ticketId: integer("ticket_id").references(() => tickets.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    actor: text("actor", { enum: ["system", "support", "operations"] }).notNull(),
    message: text("message").notNull(),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [index("ops_updates_created_idx").on(t.createdAt), index("ops_updates_incident_idx").on(t.incidentId)],
);

export const AUTOPILOT_STATUSES = ["done", "pending", "approved", "declined", "undone"] as const;
export type AutopilotStatus = (typeof AUTOPILOT_STATUSES)[number];

/** What an autopilot action does when it runs. Built by policy code only, never by the LLM. */
export interface AutopilotPlan {
  reply?: { subject: string; body: string } | null;
  /** used instead of `reply` when a person declines the action (e.g. a refund outside policy) */
  declineReply?: { subject: string; body: string } | null;
  refund?: { orderId: string; amount: number; currency: string } | null;
  resolve?: boolean;
  setStatus?: TicketStatus;
  awaitCustomer?: boolean;
  facts?: Array<{ label: string; value: string }>;
}

/**
 * One row per decision autopilot made. "done" = it acted on its own; "pending" = it stopped and asked a person
 * (the "Needs you" queue). Every row keeps its reasons, so each automatic action can be explained and undone.
 */
export const autopilotActions = sqliteTable(
  "autopilot_actions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    emailId: integer("email_id").references(() => emails.id, { onDelete: "cascade" }),
    ticketId: integer("ticket_id").references(() => tickets.id, { onDelete: "cascade" }),
    incidentId: integer("incident_id").references(() => incidents.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    status: text("status", { enum: AUTOPILOT_STATUSES }).notNull(),
    title: text("title").notNull(),
    reasons: text("reasons", { mode: "json" }).$type<string[]>().notNull(),
    plan: text("plan", { mode: "json" }).$type<AutopilotPlan>().notNull(),
    confidence: real("confidence"),
    /** makes repeatable actions (holding reply per ticket, nudge per ticket) happen once */
    dedupeKey: text("dedupe_key").unique(),
    decidedBy: text("decided_by"),
    /** name of the API key when an AI agent made the decision over MCP */
    decidedVia: text("decided_via"),
    decidedAt: ts("decided_at"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [index("autopilot_status_idx").on(t.status, t.createdAt), index("autopilot_ticket_idx").on(t.ticketId), index("autopilot_email_idx").on(t.emailId)],
);

/** Replies the system sent. In this prototype sending is simulated: the message is stored here, not emailed. */
export const outboxMessages = sqliteTable(
  "outbox_messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ticketId: integer("ticket_id").references(() => tickets.id, { onDelete: "cascade" }),
    actionId: integer("action_id").references(() => autopilotActions.id, { onDelete: "set null" }),
    toEmail: text("to_email").notNull(),
    toName: text("to_name"),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    kind: text("kind").notNull(),
    sentBy: text("sent_by", { enum: ["autopilot", "support", "operations"] }).notNull(),
    /** name of the API key when an AI agent sent it over MCP */
    sentVia: text("sent_via"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [index("outbox_ticket_idx").on(t.ticketId, t.createdAt)],
);

/** Mock order system. Stands in for the shop's real order database, which this prototype is not connected to. */
export const orders = sqliteTable("orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** canonical order number, same form as email_identifiers.value */
  orderId: text("order_id").notNull().unique(),
  raw: text("raw").notNull(),
  customerEmail: text("customer_email").notNull(),
  item: text("item").notNull(),
  total: real("total").notNull(),
  currency: text("currency").notNull(),
  placedAt: ts("placed_at").notNull(),
  refundedAmount: real("refunded_amount").notNull().default(0),
  refundedAt: ts("refunded_at"),
  /** true = generated on first lookup because no real order system is connected */
  simulated: integer("simulated", { mode: "boolean" }).notNull().default(true),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
});
