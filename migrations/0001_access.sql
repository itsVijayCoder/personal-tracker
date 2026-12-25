CREATE TABLE `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`token_hash` text NOT NULL,
	`name` text NOT NULL,
	`expires_at` integer NOT NULL,
	`unlocked_at` integer,
	`last_touch_at` integer NOT NULL,
	`last_report_at` integer NOT NULL,
	`wrong_pins` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `devices_token_hash_unique` ON `devices` (`token_hash`);--> statement-breakpoint
CREATE TABLE `grants` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`token_hash` text NOT NULL,
	`kind` text NOT NULL,
	`device_id` text,
	`recovery_code_id` text,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recovery_code_id`) REFERENCES `recovery_codes`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "grants_kind" CHECK("grants"."kind" IN ('set-up', 'recovery', 'fresh', 'export')),
	CONSTRAINT "grants_device" CHECK(("grants"."kind" IN ('fresh', 'export')) = ("grants"."device_id" IS NOT NULL)),
	CONSTRAINT "grants_recovery_code" CHECK(("grants"."kind" = 'recovery') = ("grants"."recovery_code_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `grants_token_hash_unique` ON `grants` (`token_hash`);--> statement-breakpoint
CREATE TABLE `owner` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`codes_saved_at` integer,
	CONSTRAINT "owner_one_row" CHECK("owner"."id" = 'owner')
);
--> statement-breakpoint
CREATE TABLE `passkeys` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`credential_id` text NOT NULL,
	`public_key` text NOT NULL,
	`sign_count` integer NOT NULL,
	`transports` text NOT NULL,
	`name` text NOT NULL,
	`last_used_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `passkeys_credential_id_unique` ON `passkeys` (`credential_id`);--> statement-breakpoint
CREATE TABLE `pins` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`hash` text NOT NULL,
	`salt` text NOT NULL,
	CONSTRAINT "pins_one_row" CHECK("pins"."id" = 'pins')
);
--> statement-breakpoint
CREATE TABLE `recovery_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`hash` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `recovery_codes_hash_unique` ON `recovery_codes` (`hash`);--> statement-breakpoint
ALTER TABLE `settings` ADD `lock_after` integer DEFAULT 1 NOT NULL;