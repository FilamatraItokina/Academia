ALTER TABLE `report_cards` ADD `verification_code` text;--> statement-breakpoint
ALTER TABLE `report_cards` ADD `verification_seal` text;--> statement-breakpoint
ALTER TABLE `report_cards` ADD `verification_qr_text` text;--> statement-breakpoint
CREATE UNIQUE INDEX `report_cards_verification_code_uidx` ON `report_cards` (`verification_code`);--> statement-breakpoint
ALTER TABLE `school_settings` ADD `report_card_signing_secret` text DEFAULT '' NOT NULL;