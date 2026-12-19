ALTER TABLE `report_cards` ADD `cohort_label` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `report_cards` ADD `cohort_average` text;--> statement-breakpoint
ALTER TABLE `report_cards` ADD `cohort_class_count` integer DEFAULT 1 NOT NULL;