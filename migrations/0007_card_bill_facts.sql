ALTER TABLE `card_statements` ADD `ends_on` text;--> statement-breakpoint
ALTER TABLE `card_statements` ADD `paid_from_id` text REFERENCES accounts(id);--> statement-breakpoint
CREATE INDEX `card_statements_paid_from` ON `card_statements` (`paid_from_id`) WHERE "card_statements"."paid_from_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE `transactions` ADD `not_for_bill` integer DEFAULT false NOT NULL;