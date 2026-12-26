CREATE TABLE `settlements` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`item_id` text NOT NULL,
	`date` text NOT NULL,
	`result` text NOT NULL,
	`transaction_id` text,
	`past_settled` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "settlements_result" CHECK("settlements"."result" IN ('paid', 'skipped', 'reopened')),
	CONSTRAINT "settlements_paid" CHECK(("settlements"."result" = 'paid') = ("settlements"."transaction_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `settlements_date` ON `settlements` (`item_id`,`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `settlements_transaction` ON `settlements` (`transaction_id`);--> statement-breakpoint
CREATE INDEX `settlements_past` ON `settlements` (`item_id`,`date`) WHERE "settlements"."past_settled" = 1;--> statement-breakpoint
CREATE INDEX `settlements_reopened` ON `settlements` (`item_id`,`date`) WHERE "settlements"."result" = 'reopened';--> statement-breakpoint
CREATE TABLE `usage` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`item_id` text NOT NULL,
	`week_of` text NOT NULL,
	`count` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "usage_count" CHECK("usage"."count" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `usage_week` ON `usage` (`item_id`,`week_of`);