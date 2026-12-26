CREATE TABLE IF NOT EXISTS `deliberations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`class_id` integer NOT NULL REFERENCES `classes`(`id`) ON DELETE cascade,
	`term_id` integer NOT NULL REFERENCES `terms`(`id`) ON DELETE cascade,
	`pass_threshold` real DEFAULT 10 NOT NULL,
	`status` text DEFAULT 'DRAFT' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`validated_by_user_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`validated_at` integer,
	`reopened_by_user_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`reopened_at` integer,
	`reopen_reason` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `deliberations_class_term_uidx` ON `deliberations` (`class_id`,`term_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `deliberation_decisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`deliberation_id` integer NOT NULL REFERENCES `deliberations`(`id`) ON DELETE cascade,
	`student_id` integer NOT NULL REFERENCES `students`(`id`) ON DELETE cascade,
	`general_average` text,
	`rank` integer,
	`proposed_decision` text DEFAULT 'A_DELIBERER' NOT NULL,
	`manual_decision` text,
	`justification` text,
	`modified_by_user_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`modified_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `deliberation_decisions_uidx` ON `deliberation_decisions` (`deliberation_id`,`student_id`);
--> statement-breakpoint
DELETE FROM `role_permissions` WHERE `permission_id` IN (SELECT `id` FROM `permissions` WHERE `code` IN ('exams:read','exams:manage'));
--> statement-breakpoint
DELETE FROM `permissions` WHERE `code` IN ('exams:read','exams:manage');
