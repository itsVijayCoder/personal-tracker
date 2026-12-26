CREATE TABLE `account_types` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`position` integer NOT NULL,
	`icon` text NOT NULL,
	`behaviour` text NOT NULL,
	`cash` integer NOT NULL,
	CONSTRAINT "account_types_behaviour" CHECK("account_types"."behaviour" IN ('spend', 'aside', 'card', 'loan'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `account_types_name` ON `account_types` (`name_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `account_types_works_as` ON `account_types` (`id`,`behaviour`);--> statement-breakpoint
CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`position` integer NOT NULL,
	`holder` text NOT NULL,
	`type_id` text,
	`behaviour` text,
	`colour` text NOT NULL,
	`counts` integer NOT NULL,
	`closed_at` integer,
	`statement_day` integer,
	`due_day` integer,
	`credit_limit` integer,
	`paid_from_id` text,
	FOREIGN KEY (`paid_from_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`type_id`,`behaviour`) REFERENCES `account_types`(`id`,`behaviour`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "accounts_holder" CHECK("accounts"."holder" IN ('me', 'person')),
	CONSTRAINT "accounts_type" CHECK(("accounts"."holder" = 'me') = ("accounts"."type_id" IS NOT NULL) AND ("accounts"."type_id" IS NULL) = ("accounts"."behaviour" IS NULL)),
	CONSTRAINT "accounts_card" CHECK(("accounts"."statement_day" IS NULL) = ("accounts"."paid_from_id" IS NULL) AND ("accounts"."due_day" IS NULL) = ("accounts"."paid_from_id" IS NULL)),
	CONSTRAINT "accounts_days" CHECK("accounts"."statement_day" BETWEEN 1 AND 28 AND "accounts"."due_day" BETWEEN 1 AND 28),
	CONSTRAINT "accounts_limit" CHECK("accounts"."credit_limit" > 0),
	CONSTRAINT "accounts_payer" CHECK("accounts"."paid_from_id" <> "accounts"."id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_open_name` ON `accounts` (`holder`,`name_key`) WHERE "accounts"."closed_at" IS NULL;--> statement-breakpoint
CREATE INDEX `accounts_type` ON `accounts` (`type_id`);--> statement-breakpoint
CREATE INDEX `accounts_paid_from` ON `accounts` (`paid_from_id`);--> statement-breakpoint
CREATE TABLE `balance_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`account_id` text NOT NULL,
	`amount` integer NOT NULL,
	`date` text NOT NULL,
	`checked_at` integer NOT NULL,
	`gap` integer NOT NULL,
	`of_statement` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `balance_checks_latest` ON `balance_checks` (`account_id`,`date`,`checked_at`);--> statement-breakpoint
CREATE TABLE `card_statements` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`account_id` text NOT NULL,
	`statement_date` text NOT NULL,
	`due_date` text NOT NULL,
	`amount` integer NOT NULL,
	`confirmed` integer NOT NULL,
	`reopened` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `card_statements_day` ON `card_statements` (`account_id`,`statement_date`);--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`position` integer NOT NULL,
	`kind` text NOT NULL,
	`parent_id` text,
	`icon` text,
	`hidden` integer NOT NULL,
	`starter` text,
	FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "categories_kind" CHECK("categories"."kind" IN ('out', 'in')),
	CONSTRAINT "categories_icon" CHECK(("categories"."parent_id" IS NULL) = ("categories"."icon" IS NOT NULL)),
	CONSTRAINT "categories_parent_other" CHECK("categories"."parent_id" <> "categories"."id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_starter_unique` ON `categories` (`starter`);--> statement-breakpoint
CREATE UNIQUE INDEX `categories_main_name` ON `categories` (`kind`,`name_key`) WHERE "categories"."hidden" = 0 AND "categories"."parent_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `categories_smaller_name` ON `categories` (`parent_id`,`name_key`) WHERE "categories"."hidden" = 0 AND "categories"."parent_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `categories_parent` ON `categories` (`parent_id`);--> statement-breakpoint
CREATE TABLE `items` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`series_id` text NOT NULL,
	`entry_kind` text NOT NULL,
	`label` text NOT NULL,
	`account_id` text NOT NULL,
	`to_account_id` text,
	`name` text NOT NULL,
	`amount` integer NOT NULL,
	`category_id` text,
	`rule` text NOT NULL,
	`starts_on` text NOT NULL,
	`ends_on` text,
	`is_main_income` integer NOT NULL,
	`trial_ends` text,
	`tracks_use` integer NOT NULL,
	`cancel_url` text,
	`rate_bps` integer,
	`status` text NOT NULL,
	`client_id` text,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "items_kind" CHECK("items"."entry_kind" IN ('out', 'in', 'move')),
	CONSTRAINT "items_label" CHECK("items"."label" IN ('bill', 'subscription', 'income', 'loan', 'move')),
	CONSTRAINT "items_status" CHECK("items"."status" IN ('active', 'ended')),
	CONSTRAINT "items_amount" CHECK("items"."amount" > 0),
	CONSTRAINT "items_rate" CHECK("items"."rate_bps" IS NULL OR ("items"."rate_bps" >= 0 AND "items"."label" = 'loan')),
	CONSTRAINT "items_move" CHECK(("items"."entry_kind" = 'move') = ("items"."to_account_id" IS NOT NULL)),
	CONSTRAINT "items_two_accounts" CHECK("items"."to_account_id" <> "items"."account_id"),
	CONSTRAINT "items_rule" CHECK(json_type("items"."rule") = 'object')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `items_client_id_unique` ON `items` (`client_id`);--> statement-breakpoint
CREATE INDEX `items_status` ON `items` (`status`);--> statement-breakpoint
CREATE INDEX `items_account` ON `items` (`account_id`);--> statement-breakpoint
CREATE INDEX `items_to_account` ON `items` (`to_account_id`);--> statement-breakpoint
CREATE INDEX `items_category` ON `items` (`category_id`);--> statement-breakpoint
ALTER TABLE `settings` ADD `pay_account_id` text REFERENCES accounts(id);--> statement-breakpoint
ALTER TABLE `settings` ADD `income_account_id` text REFERENCES accounts(id);