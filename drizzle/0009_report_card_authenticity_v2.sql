ALTER TABLE `report_cards` ADD `signature_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `report_cards` ADD `signing_key_id` text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `revoked_report_card_codes` (
	`code` text PRIMARY KEY NOT NULL,
	`report_card_id` integer,
	`reason` text DEFAULT 'REOPENED' NOT NULL,
	`revoked_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `revoked_report_card_codes_card_idx` ON `revoked_report_card_codes` (`report_card_id`);
