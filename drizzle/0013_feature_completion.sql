ALTER TABLE `report_cards` ADD COLUMN `promotion_decision` text DEFAULT 'A_DELIBERER' NOT NULL;
--> statement-breakpoint
ALTER TABLE `report_cards` ADD COLUMN `level_rank` integer;
--> statement-breakpoint
ALTER TABLE `report_cards` ADD COLUMN `level_total_students` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `school_settings` ADD COLUMN `school_slogan` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `school_settings` ADD COLUMN `header_subtitle` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `subjects` ADD COLUMN `color` text DEFAULT '#1e4ed8' NOT NULL;
--> statement-breakpoint
ALTER TABLE `subjects` ADD COLUMN `discipline_color` text DEFAULT '#1e4ed8' NOT NULL;
--> statement-breakpoint
ALTER TABLE `subjects` ADD COLUMN `display_order` integer DEFAULT 100 NOT NULL;
--> statement-breakpoint
ALTER TABLE `subjects` ADD COLUMN `series_group` text DEFAULT 'GENERAL' NOT NULL;
--> statement-breakpoint
ALTER TABLE `class_subjects` ADD COLUMN `display_order` integer DEFAULT 100 NOT NULL;
--> statement-breakpoint
ALTER TABLE `school_events` ADD COLUMN `is_administrative` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `school_events` ADD COLUMN `color` text DEFAULT '#1e4ed8' NOT NULL;
--> statement-breakpoint
ALTER TABLE `levels` ADD COLUMN `category_code` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE TABLE `technical_categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `technical_categories_code_unique` ON `technical_categories` (`code`);
--> statement-breakpoint
INSERT OR IGNORE INTO `technical_categories` (`code`, `name`, `description`, `is_active`) VALUES
	('FM', 'Fabrication & Maintenance (FM)', 'Filière technique orientation fabrication mécanique et maintenance.', 1),
	('EN', 'Énergie & Électrotechnique (EN)', 'Filière technique orientation énergie, électricité et électrotechnique.', 1),
	('GN', 'Génie & Numérique (GN)', 'Filière technique orientation génie civil, industriel et systèmes numériques.', 1);
--> statement-breakpoint
CREATE TABLE `timetable_breaks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`academic_year_id` integer NOT NULL,
	`label` text NOT NULL,
	`break_type` text DEFAULT 'RECESS' NOT NULL,
	`day_of_week` integer,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`sort_order` integer DEFAULT 1 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`academic_year_id`) REFERENCES `academic_years`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `timetable_breaks_year_idx` ON `timetable_breaks` (`academic_year_id`);
--> statement-breakpoint
CREATE INDEX `timetable_breaks_day_time_idx` ON `timetable_breaks` (`day_of_week`, `start_time`);
--> statement-breakpoint
CREATE TABLE `exam_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`academic_year_id` integer NOT NULL,
	`term_id` integer,
	`level_id` integer,
	`series_id` integer,
	`name` text NOT NULL,
	`exam_type` text DEFAULT 'TRIMESTRIEL' NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`status` text DEFAULT 'PLANNED' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_by_user_id` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`academic_year_id`) REFERENCES `academic_years`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`term_id`) REFERENCES `terms`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`level_id`) REFERENCES `levels`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`series_id`) REFERENCES `series`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `exam_sessions_year_idx` ON `exam_sessions` (`academic_year_id`);
--> statement-breakpoint
CREATE INDEX `exam_sessions_dates_idx` ON `exam_sessions` (`start_date`, `end_date`);
--> statement-breakpoint
CREATE TABLE `exam_papers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` integer NOT NULL,
	`subject_id` integer NOT NULL,
	`class_id` integer,
	`classroom_id` integer,
	`exam_date` text NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`max_score` text DEFAULT '20.00' NOT NULL,
	`coefficient` text DEFAULT '1.0' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `exam_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`classroom_id`) REFERENCES `classrooms`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `exam_papers_session_idx` ON `exam_papers` (`session_id`);
--> statement-breakpoint
CREATE INDEX `exam_papers_date_idx` ON `exam_papers` (`exam_date`);
--> statement-breakpoint
CREATE TABLE `exam_candidates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` integer NOT NULL,
	`student_id` integer NOT NULL,
	`class_id` integer NOT NULL,
	`candidate_number` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'REGISTERED' NOT NULL,
	`final_average` text,
	`rank` integer,
	`decision` text DEFAULT 'A_DELIBERER' NOT NULL,
	`mention` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `exam_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `exam_candidates_session_student_uidx` ON `exam_candidates` (`session_id`, `student_id`);
--> statement-breakpoint
CREATE INDEX `exam_candidates_session_idx` ON `exam_candidates` (`session_id`);
--> statement-breakpoint
CREATE TABLE `exam_invigilators` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`paper_id` integer NOT NULL,
	`teacher_id` integer,
	`user_id` integer,
	`role` text DEFAULT 'INVIGILATOR' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`paper_id`) REFERENCES `exam_papers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `exam_invigilators_paper_idx` ON `exam_invigilators` (`paper_id`);
--> statement-breakpoint
CREATE TABLE `exam_results` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`paper_id` integer NOT NULL,
	`candidate_id` integer NOT NULL,
	`score` text,
	`is_absent` integer DEFAULT false NOT NULL,
	`comment` text DEFAULT '' NOT NULL,
	`recorded_by_user_id` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`paper_id`) REFERENCES `exam_papers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`candidate_id`) REFERENCES `exam_candidates`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `exam_results_paper_candidate_uidx` ON `exam_results` (`paper_id`, `candidate_id`);
--> statement-breakpoint
CREATE INDEX `exam_results_candidate_idx` ON `exam_results` (`candidate_id`);
--> statement-breakpoint
CREATE TABLE `exam_deliberations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` integer NOT NULL,
	`deliberation_date` text NOT NULL,
	`president_name` text DEFAULT '' NOT NULL,
	`secretary_name` text DEFAULT '' NOT NULL,
	`summary_notes` text DEFAULT '' NOT NULL,
	`pass_threshold` text DEFAULT '10.0' NOT NULL,
	`pv_number` text,
	`status` text DEFAULT 'DRAFT' NOT NULL,
	`validated_by_user_id` integer,
	`validated_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `exam_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`validated_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `exam_deliberations_pv_number_uidx` ON `exam_deliberations` (`pv_number`);
--> statement-breakpoint
CREATE INDEX `exam_deliberations_session_idx` ON `exam_deliberations` (`session_id`);
--> statement-breakpoint
CREATE TABLE `result_archives` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`academic_year_id` integer NOT NULL,
	`academic_year_name` text NOT NULL,
	`class_id` integer NOT NULL,
	`class_name` text NOT NULL,
	`level_name` text NOT NULL,
	`series_name` text DEFAULT '' NOT NULL,
	`term_id` integer,
	`term_name` text NOT NULL,
	`students_count` integer DEFAULT 0 NOT NULL,
	`class_average` text,
	`cohort_average` text,
	`archived_by_user_id` integer,
	`archived_by_name` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`archived_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `result_archives_year_class_idx` ON `result_archives` (`academic_year_id`, `class_id`);
--> statement-breakpoint
CREATE INDEX `result_archives_term_idx` ON `result_archives` (`term_id`);
--> statement-breakpoint
CREATE TABLE `result_archive_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`archive_id` integer NOT NULL,
	`student_id` integer NOT NULL,
	`student_matricule` text NOT NULL,
	`student_last_name` text NOT NULL,
	`student_first_name` text NOT NULL,
	`general_average` text,
	`class_rank` integer,
	`level_rank` integer,
	`total_students` integer DEFAULT 0 NOT NULL,
	`absences_count` integer DEFAULT 0 NOT NULL,
	`lates_count` integer DEFAULT 0 NOT NULL,
	`honor_mention` text DEFAULT '' NOT NULL,
	`promotion_decision` text DEFAULT 'A_DELIBERER' NOT NULL,
	`council_remark` text DEFAULT '' NOT NULL,
	`subjects_json` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`archive_id`) REFERENCES `result_archives`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `result_archive_entries_archive_idx` ON `result_archive_entries` (`archive_id`);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'TODO' NOT NULL,
	`priority` text DEFAULT 'MEDIUM' NOT NULL,
	`due_date` text,
	`scheduled_at` text,
	`assignee_user_id` integer,
	`created_by_user_id` integer,
	`completed_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`assignee_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `tasks_assignee_idx` ON `tasks` (`assignee_user_id`);
--> statement-breakpoint
CREATE INDEX `tasks_status_idx` ON `tasks` (`status`);
--> statement-breakpoint
CREATE INDEX `tasks_due_date_idx` ON `tasks` (`due_date`);
--> statement-breakpoint
CREATE TABLE `internal_notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`task_id` integer,
	`notif_type` text DEFAULT 'TASK_ASSIGNED' NOT NULL,
	`title` text NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`is_read` integer DEFAULT false NOT NULL,
	`read_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `internal_notifications_user_read_idx` ON `internal_notifications` (`user_id`, `is_read`);
--> statement-breakpoint
CREATE TABLE `user_access_scopes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`scope_type` text NOT NULL,
	`scope_value` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_access_scopes_uidx` ON `user_access_scopes` (`user_id`, `scope_type`, `scope_value`);
--> statement-breakpoint
CREATE INDEX `user_access_scopes_user_idx` ON `user_access_scopes` (`user_id`);
