ALTER TABLE `emails` ADD `body_format` text DEFAULT 'text' NOT NULL;--> statement-breakpoint
ALTER TABLE `emails` ADD `body_html` text;--> statement-breakpoint
ALTER TABLE `emails` ADD `hidden_text` text;