CREATE TABLE `decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`quiet_until` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `decisions_quiet` ON `decisions` (`quiet_until`);--> statement-breakpoint
ALTER TABLE `settings` ADD `cushion` integer DEFAULT 1000000 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `set_up_next` text DEFAULT 'accounts' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `tracking_since` text;--> statement-breakpoint
CREATE INDEX `transactions_entered` ON `transactions` (`entered_at`,`id`);