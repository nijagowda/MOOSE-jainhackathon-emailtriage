CREATE TABLE `autopilot_actions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email_id` integer,
	`ticket_id` integer,
	`incident_id` integer,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`title` text NOT NULL,
	`reasons` text NOT NULL,
	`plan` text NOT NULL,
	`confidence` real,
	`dedupe_key` text,
	`decided_by` text,
	`decided_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`email_id`) REFERENCES `emails`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`incident_id`) REFERENCES `incidents`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `autopilot_actions_dedupe_key_unique` ON `autopilot_actions` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `autopilot_status_idx` ON `autopilot_actions` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `autopilot_ticket_idx` ON `autopilot_actions` (`ticket_id`);--> statement-breakpoint
CREATE INDEX `autopilot_email_idx` ON `autopilot_actions` (`email_id`);--> statement-breakpoint
CREATE TABLE `orders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` text NOT NULL,
	`raw` text NOT NULL,
	`customer_email` text NOT NULL,
	`item` text NOT NULL,
	`total` real NOT NULL,
	`currency` text NOT NULL,
	`placed_at` integer NOT NULL,
	`refunded_amount` real DEFAULT 0 NOT NULL,
	`refunded_at` integer,
	`simulated` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `orders_order_id_unique` ON `orders` (`order_id`);--> statement-breakpoint
CREATE TABLE `outbox_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ticket_id` integer,
	`action_id` integer,
	`to_email` text NOT NULL,
	`to_name` text,
	`subject` text NOT NULL,
	`body` text NOT NULL,
	`kind` text NOT NULL,
	`sent_by` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`action_id`) REFERENCES `autopilot_actions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `outbox_ticket_idx` ON `outbox_messages` (`ticket_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `email_analyses` ADD `confidence` real;--> statement-breakpoint
ALTER TABLE `tickets` ADD `awaiting_customer_since` integer;--> statement-breakpoint
ALTER TABLE `tickets` ADD `nudged_at` integer;