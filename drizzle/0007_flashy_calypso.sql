PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_school_settings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`school_name` text DEFAULT 'Lycée Académia' NOT NULL,
	`school_type` text DEFAULT 'LYCEE_COLLEGE' NOT NULL,
	`academic_system` text DEFAULT 'TRIMESTER' NOT NULL,
	`grading_scale` integer DEFAULT 20 NOT NULL,
	`currency` text DEFAULT 'MGA' NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`prefect_name` text DEFAULT '' NOT NULL,
	`prefect_title` text DEFAULT 'Préfet d’études' NOT NULL,
	`report_card_signing_secret` text DEFAULT '' NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_school_settings`("id", "school_name", "school_type", "academic_system", "grading_scale", "currency", "address", "phone", "email", "prefect_name", "prefect_title", "report_card_signing_secret", "updated_at") SELECT "id", "school_name", "school_type", "academic_system", "grading_scale", "currency", "address", "phone", "email", "prefect_name", "prefect_title", "report_card_signing_secret", "updated_at" FROM `school_settings`;--> statement-breakpoint
DROP TABLE `school_settings`;--> statement-breakpoint
ALTER TABLE `__new_school_settings` RENAME TO `school_settings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `__new_schools` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`password_hash` text NOT NULL,
	`app_name` text DEFAULT '' NOT NULL,
	`app_icon_url` text DEFAULT '' NOT NULL,
	`school_type` text DEFAULT 'LYCEE_COLLEGE' NOT NULL,
	`academic_system` text DEFAULT 'TRIMESTER' NOT NULL,
	`grading_scale` integer DEFAULT 20 NOT NULL,
	`currency` text DEFAULT 'MGA' NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_schools`("id", "name", "normalized_name", "password_hash", "app_name", "app_icon_url", "school_type", "academic_system", "grading_scale", "currency", "address", "phone", "email", "is_active", "created_at", "updated_at") SELECT "id", "name", "normalized_name", "password_hash", "app_name", "app_icon_url", "school_type", "academic_system", "grading_scale", "currency", "address", "phone", "email", "is_active", "created_at", "updated_at" FROM `schools`;--> statement-breakpoint
DROP TABLE `schools`;--> statement-breakpoint
ALTER TABLE `__new_schools` RENAME TO `schools`;--> statement-breakpoint
CREATE UNIQUE INDEX `schools_normalized_name_unique` ON `schools` (`normalized_name`);--> statement-breakpoint
CREATE UNIQUE INDEX `schools_normalized_name_idx` ON `schools` (`normalized_name`);--> statement-breakpoint
CREATE INDEX `schools_is_active_idx` ON `schools` (`is_active`);--> statement-breakpoint
ALTER TABLE `academic_years` ADD `slogan` text;