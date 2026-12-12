ALTER TABLE `autopilot_actions` ADD `decided_via` text;--> statement-breakpoint
ALTER TABLE `outbox_messages` ADD `sent_via` text;