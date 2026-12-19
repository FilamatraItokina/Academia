CREATE TABLE `idempotency_keys` (
	`key` text NOT NULL,
	`school_id` integer DEFAULT 0 NOT NULL,
	`user_id` integer DEFAULT 0 NOT NULL,
	`method` text NOT NULL,
	`path` text NOT NULL,
	`status_code` integer NOT NULL,
	`response_body` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`key`, `school_id`, `user_id`)
);
--> statement-breakpoint
CREATE INDEX `idempotency_keys_created_at_idx` ON `idempotency_keys` (`created_at`);--> statement-breakpoint
CREATE TABLE `schools` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`password_hash` text NOT NULL,
	`school_type` text DEFAULT 'LYCEE_COLLEGE' NOT NULL,
	`academic_system` text DEFAULT 'TRIMESTER' NOT NULL,
	`grading_scale` integer DEFAULT 20 NOT NULL,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `schools_normalized_name_unique` ON `schools` (`normalized_name`);--> statement-breakpoint
CREATE UNIQUE INDEX `schools_normalized_name_idx` ON `schools` (`normalized_name`);--> statement-breakpoint
CREATE INDEX `schools_is_active_idx` ON `schools` (`is_active`);