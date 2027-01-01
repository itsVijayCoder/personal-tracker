CREATE TABLE `goal_corrections` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`goal_id` text NOT NULL,
	`amount` integer NOT NULL,
	`date` text NOT NULL,
	`balance_check_id` text,
	`keeps` integer NOT NULL,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`balance_check_id`) REFERENCES `balance_checks`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "goal_corrections_amount" CHECK("goal_corrections"."amount" <> 0)
);
--> statement-breakpoint
CREATE INDEX `goal_corrections_goal` ON `goal_corrections` (`goal_id`);--> statement-breakpoint
CREATE INDEX `goal_corrections_check` ON `goal_corrections` (`balance_check_id`) WHERE "goal_corrections"."balance_check_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `goals` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`position` integer NOT NULL,
	`target` integer NOT NULL,
	`monthly` integer,
	`opening` integer NOT NULL,
	`status` text NOT NULL,
	CONSTRAINT "goals_status" CHECK("goals"."status" IN ('active', 'ended')),
	CONSTRAINT "goals_target" CHECK("goals"."target" > 0),
	CONSTRAINT "goals_monthly" CHECK("goals"."monthly" > 0),
	CONSTRAINT "goals_opening" CHECK("goals"."opening" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `goals_active_name` ON `goals` (`name_key`) WHERE "goals"."status" = 'active';--> statement-breakpoint
ALTER TABLE `items` ADD `goal_id` text REFERENCES goals(id);--> statement-breakpoint
CREATE INDEX `items_goal` ON `items` (`goal_id`) WHERE "items"."goal_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE `transactions` ADD `goal_id` text REFERENCES goals(id);--> statement-breakpoint
CREATE INDEX `transactions_goal` ON `transactions` (`goal_id`,`kind`,`account_id`,`to_account_id`,`date`,`amount`) WHERE "transactions"."goal_id" IS NOT NULL;