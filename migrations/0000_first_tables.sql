CREATE TABLE `settings` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`time_zone` text DEFAULT 'Asia/Kolkata' NOT NULL,
	`look` text DEFAULT '{}' NOT NULL,
	`layout` text DEFAULT '{}' NOT NULL,
	CONSTRAINT "settings_one_row" CHECK("settings"."id" = 'settings'),
	CONSTRAINT "settings_look_object" CHECK(json_type("settings"."look") = 'object'),
	CONSTRAINT "settings_layout_object" CHECK(json_type("settings"."layout") = 'object')
);
--> statement-breakpoint
CREATE TABLE `changes` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`label` text NOT NULL,
	`list` text NOT NULL,
	`undone` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `commit_guard` (
	`same_revision` integer,
	`same_versions` integer,
	CONSTRAINT "revision_moved" CHECK("commit_guard"."same_revision" = 1),
	CONSTRAINT "version_moved" CHECK("commit_guard"."same_versions" = 1)
);
--> statement-breakpoint
CREATE TABLE `data_state` (
	`id` text PRIMARY KEY NOT NULL,
	`generation` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "data_state_one_row" CHECK("data_state"."id" = 'data_state')
);
--> statement-breakpoint
CREATE TABLE `used_once` (
	`kind` text NOT NULL,
	`key` text NOT NULL,
	`used_at` integer NOT NULL,
	PRIMARY KEY(`kind`, `key`)
);
--> statement-breakpoint
-- Written by hand: the two rows that exist from the start. Everything else in them has a default.
INSERT INTO `settings` (`id`) VALUES ('settings');
--> statement-breakpoint
INSERT INTO `data_state` (`id`) VALUES ('data_state');
