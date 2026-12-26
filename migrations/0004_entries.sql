CREATE TABLE `category_words` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`kind` text NOT NULL,
	`words` text NOT NULL,
	`category_id` text NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "category_words_kind" CHECK("category_words"."kind" IN ('out', 'in'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `category_words_once` ON `category_words` (`kind`,`words`);--> statement-breakpoint
CREATE INDEX `category_words_category` ON `category_words` (`category_id`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`kind` text NOT NULL,
	`account_id` text NOT NULL,
	`to_account_id` text,
	`amount` integer NOT NULL,
	`date` text NOT NULL,
	`entered_at` integer NOT NULL,
	`note` text NOT NULL,
	`category_id` text,
	`item_id` text,
	`assumed` integer NOT NULL,
	`before_check` integer NOT NULL,
	`to_before_check` integer NOT NULL,
	`next_bill` integer NOT NULL,
	`client_id` text,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "transactions_kind" CHECK("transactions"."kind" IN ('out', 'in', 'back', 'move')),
	CONSTRAINT "transactions_amount" CHECK("transactions"."amount" > 0),
	CONSTRAINT "transactions_move" CHECK(("transactions"."kind" = 'move') = ("transactions"."to_account_id" IS NOT NULL)),
	CONSTRAINT "transactions_two_accounts" CHECK("transactions"."to_account_id" <> "transactions"."account_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transactions_client_id_unique` ON `transactions` (`client_id`);--> statement-breakpoint
CREATE INDEX `transactions_date` ON `transactions` (`date`,`entered_at`,`id`);--> statement-breakpoint
CREATE INDEX `transactions_kind` ON `transactions` (`kind`,`date`,`entered_at`,`id`);--> statement-breakpoint
CREATE INDEX `transactions_account` ON `transactions` (`account_id`,`date`,`entered_at`,`id`);--> statement-breakpoint
CREATE INDEX `transactions_to_account` ON `transactions` (`to_account_id`,`date`,`entered_at`,`id`);--> statement-breakpoint
CREATE INDEX `transactions_category` ON `transactions` (`category_id`,`date`);--> statement-breakpoint
CREATE INDEX `transactions_item` ON `transactions` (`item_id`);--> statement-breakpoint
ALTER TABLE `card_statements` ADD `transaction_id` text REFERENCES transactions(id);--> statement-breakpoint
CREATE INDEX `card_statements_transaction` ON `card_statements` (`transaction_id`);