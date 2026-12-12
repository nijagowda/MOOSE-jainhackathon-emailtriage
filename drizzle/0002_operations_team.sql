CREATE TABLE `ops_updates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`incident_id` integer,
	`ticket_id` integer,
	`kind` text NOT NULL,
	`actor` text NOT NULL,
	`message` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`incident_id`) REFERENCES `incidents`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ops_updates_created_idx` ON `ops_updates` (`created_at`);--> statement-breakpoint
CREATE INDEX `ops_updates_incident_idx` ON `ops_updates` (`incident_id`);--> statement-breakpoint
UPDATE `tickets` SET `department` = 'operations', `routing_reason` = 'Same bug reported by several customers: handed to the Operations team.' WHERE `incident_id` IS NOT NULL;--> statement-breakpoint
INSERT INTO `ops_updates` (`incident_id`, `kind`, `actor`, `message`, `created_at`) SELECT `id`, 'handed_over', 'system', 'Bug sent to Operations: "' || replace(`title`, 'Possible incident: ', '') || '".', `created_at` FROM `incidents`;
