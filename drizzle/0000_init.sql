CREATE TABLE `activity_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ticket_id` integer,
	`email_id` integer,
	`type` text NOT NULL,
	`actor` text NOT NULL,
	`message` text NOT NULL,
	`meta` text,
	`idempotency_key` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`email_id`) REFERENCES `emails`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `activity_logs_idempotency_key_unique` ON `activity_logs` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `activity_ticket_idx` ON `activity_logs` (`ticket_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `activity_created_idx` ON `activity_logs` (`created_at`);--> statement-breakpoint
CREATE TABLE `customers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email` text NOT NULL,
	`name` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customers_email_unique` ON `customers` (`email`);--> statement-breakpoint
CREATE TABLE `duplicate_suppressions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`original_email_id` integer NOT NULL,
	`matched_on` text NOT NULL,
	`attempted_message_id` text,
	`source` text NOT NULL,
	`attempted_at` integer NOT NULL,
	FOREIGN KEY (`original_email_id`) REFERENCES `emails`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `email_analyses` (
	`email_id` integer PRIMARY KEY NOT NULL,
	`category` text NOT NULL,
	`category_source` text NOT NULL,
	`reasoning_tags` text NOT NULL,
	`reasoning` text NOT NULL,
	`sentiment` text NOT NULL,
	`llm_urgency` text,
	`rule_urgency` text NOT NULL,
	`final_urgency` text NOT NULL,
	`urgency_factors` text NOT NULL,
	`urgency_explanation` text NOT NULL,
	`summary` text NOT NULL,
	`requested_action` text,
	`product` text,
	`amount` real,
	`currency` text,
	`is_follow_up` integer NOT NULL,
	`injection_suspected` integer DEFAULT false NOT NULL,
	`provider` text NOT NULL,
	`model` text,
	`latency_ms` integer,
	`ai_error` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`email_id`) REFERENCES `emails`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `email_identifiers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email_id` integer NOT NULL,
	`kind` text NOT NULL,
	`value` text NOT NULL,
	`raw` text NOT NULL,
	`source` text NOT NULL,
	FOREIGN KEY (`email_id`) REFERENCES `emails`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `identifiers_lookup_idx` ON `email_identifiers` (`kind`,`value`);--> statement-breakpoint
CREATE UNIQUE INDEX `identifiers_unique` ON `email_identifiers` (`email_id`,`kind`,`value`);--> statement-breakpoint
CREATE TABLE `emails` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`message_id` text,
	`content_hash` text NOT NULL,
	`customer_id` integer NOT NULL,
	`ticket_id` integer,
	`from_name` text,
	`from_email` text NOT NULL,
	`subject` text NOT NULL,
	`normalized_subject` text NOT NULL,
	`body` text NOT NULL,
	`in_reply_to` text,
	`references` text,
	`received_at` integer NOT NULL,
	`source` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `emails_message_id_unique` ON `emails` (`message_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `emails_content_hash_unique` ON `emails` (`content_hash`);--> statement-breakpoint
CREATE INDEX `emails_customer_idx` ON `emails` (`customer_id`);--> statement-breakpoint
CREATE INDEX `emails_ticket_idx` ON `emails` (`ticket_id`);--> statement-breakpoint
CREATE INDEX `emails_status_idx` ON `emails` (`status`,`received_at`);--> statement-breakpoint
CREATE INDEX `emails_norm_subject_idx` ON `emails` (`normalized_subject`);--> statement-breakpoint
CREATE TABLE `embeddings` (
	`email_id` integer PRIMARY KEY NOT NULL,
	`model` text NOT NULL,
	`dims` integer NOT NULL,
	`vector` blob NOT NULL,
	FOREIGN KEY (`email_id`) REFERENCES `emails`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `incidents` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`severity` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`suggested_investigation` text NOT NULL,
	`first_reported_at` integer NOT NULL,
	`last_reported_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `reply_drafts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ticket_id` integer NOT NULL,
	`body` text NOT NULL,
	`source` text NOT NULL,
	`provider` text,
	`warnings` text NOT NULL,
	`version` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `drafts_ticket_version` ON `reply_drafts` (`ticket_id`,`version`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sla_policies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`category` text,
	`urgency` text,
	`resolution_minutes` integer NOT NULL,
	`enabled` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `thread_matches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email_id` integer NOT NULL,
	`candidate_ticket_id` integer,
	`decision` text NOT NULL,
	`total_score` real,
	`sender_score` real,
	`identifier_score` real,
	`subject_score` real,
	`semantic_score` real,
	`semantic_method` text,
	`blockers` text NOT NULL,
	`explanation` text NOT NULL,
	`candidates` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`email_id`) REFERENCES `emails`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`candidate_ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `matches_email_idx` ON `thread_matches` (`email_id`);--> statement-breakpoint
CREATE TABLE `tickets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`customer_id` integer NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`category` text NOT NULL,
	`sentiment` text NOT NULL,
	`base_urgency` text NOT NULL,
	`effective_priority` text NOT NULL,
	`priority_reasons` text NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`department` text,
	`routing_reason` text,
	`follow_up_count` integer DEFAULT 0 NOT NULL,
	`escalation_level` integer DEFAULT 0 NOT NULL,
	`sla_policy_id` integer,
	`sla_policy_name` text NOT NULL,
	`sla_deadline` integer NOT NULL,
	`incident_id` integer,
	`created_at` integer NOT NULL,
	`last_activity_at` integer NOT NULL,
	`resolved_at` integer,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sla_policy_id`) REFERENCES `sla_policies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`incident_id`) REFERENCES `incidents`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `tickets_customer_status_idx` ON `tickets` (`customer_id`,`status`);--> statement-breakpoint
CREATE INDEX `tickets_status_deadline_idx` ON `tickets` (`status`,`sla_deadline`);--> statement-breakpoint
CREATE INDEX `tickets_incident_idx` ON `tickets` (`incident_id`);