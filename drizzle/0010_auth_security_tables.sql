CREATE TABLE IF NOT EXISTS `revoked_session_jtis` (
	`jti` text PRIMARY KEY NOT NULL,
	`user_id` integer,
	`expires_at` integer NOT NULL,
	`revoked_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `revoked_session_jtis_expires_idx` ON `revoked_session_jtis` (`expires_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `login_attempts` (
	`attempt_key` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`ip_address` text NOT NULL,
	`failures` integer DEFAULT 0 NOT NULL,
	`locked_until` integer DEFAULT 0 NOT NULL,
	`last_seen_at` integer DEFAULT 0 NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `login_attempts_locked_idx` ON `login_attempts` (`locked_until`);
