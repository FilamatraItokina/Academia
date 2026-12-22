CREATE TABLE IF NOT EXISTS `idempotency_keys_new` (
	`key` text NOT NULL,
	`user_id` integer DEFAULT 0 NOT NULL,
	`method` text NOT NULL,
	`path` text NOT NULL,
	`request_hash` text NOT NULL,
	`state` text DEFAULT 'IN_PROGRESS' NOT NULL,
	`status_code` integer,
	`response_body` text,
	`expires_at` integer NOT NULL,
	`locked_until` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`key`, `user_id`, `method`, `path`)
);--> statement-breakpoint
INSERT OR IGNORE INTO `idempotency_keys_new` (
	`key`,
	`user_id`,
	`method`,
	`path`,
	`request_hash`,
	`state`,
	`status_code`,
	`response_body`,
	`expires_at`,
	`locked_until`,
	`created_at`
)
SELECT
	`key`,
	`user_id`,
	`method`,
	`path`,
	'',
	'COMPLETED',
	`status_code`,
	`response_body`,
	`created_at` + 86400000,
	NULL,
	`created_at`
FROM `idempotency_keys`;--> statement-breakpoint
DROP TABLE `idempotency_keys`;--> statement-breakpoint
ALTER TABLE `idempotency_keys_new` RENAME TO `idempotency_keys`;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idempotency_keys_created_at_idx` ON `idempotency_keys` (`created_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idempotency_keys_expires_at_idx` ON `idempotency_keys` (`expires_at`);
