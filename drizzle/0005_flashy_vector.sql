CREATE TABLE `assessment_groups` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`academic_year_id` integer NOT NULL,
	`term_id` integer NOT NULL,
	`level_id` integer NOT NULL,
	`series_id` integer,
	`title` text NOT NULL,
	`assessment_type` text DEFAULT 'TEST' NOT NULL,
	`assessment_date` text NOT NULL,
	`max_score` text DEFAULT '20.00' NOT NULL,
	`weight` text DEFAULT '1.00' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`is_published` integer DEFAULT false NOT NULL,
	`created_by_user_id` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`academic_year_id`) REFERENCES `academic_years`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`term_id`) REFERENCES `terms`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`level_id`) REFERENCES `levels`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`series_id`) REFERENCES `series`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `assessment_groups_cohort_term_idx` ON `assessment_groups` (`academic_year_id`,`term_id`,`level_id`);--> statement-breakpoint
CREATE INDEX `assessment_groups_term_idx` ON `assessment_groups` (`term_id`);--> statement-breakpoint
CREATE INDEX `assessment_groups_date_idx` ON `assessment_groups` (`assessment_date`);--> statement-breakpoint
ALTER TABLE `assessments` ADD `group_id` integer REFERENCES assessment_groups(id);--> statement-breakpoint
CREATE INDEX `assessments_group_idx` ON `assessments` (`group_id`);--> statement-breakpoint
ALTER TABLE `classes` ADD `homeroom_teacher_id` integer REFERENCES teachers(id);--> statement-breakpoint
ALTER TABLE `school_settings` ADD `prefect_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `school_settings` ADD `prefect_title` text DEFAULT 'Préfet d’études' NOT NULL;