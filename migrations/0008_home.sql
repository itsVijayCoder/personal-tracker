CREATE TABLE `decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`quiet_until` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `decisions_quiet` ON `decisions` (`quiet_until`);--> statement-breakpoint
CREATE INDEX `transactions_entered` ON `transactions` (`entered_at`,`id`);