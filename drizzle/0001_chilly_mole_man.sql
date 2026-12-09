CREATE TABLE `works` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`location` text DEFAULT '' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `audit` ADD `work_id` text DEFAULT 'dru-cmgr' NOT NULL;--> statement-breakpoint
ALTER TABLE `entries` ADD `work_id` text DEFAULT 'dru-cmgr' NOT NULL;--> statement-breakpoint
ALTER TABLE `files` ADD `work_id` text DEFAULT 'dru-cmgr' NOT NULL;