ALTER TABLE `items` ADD `since` integer;--> statement-breakpoint
ALTER TABLE `transactions` ADD `person_since` integer;--> statement-breakpoint
CREATE INDEX `transactions_person` ON `transactions` (`person_since`) WHERE "transactions"."person_since" IS NOT NULL;