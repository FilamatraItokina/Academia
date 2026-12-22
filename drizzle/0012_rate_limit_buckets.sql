CREATE TABLE IF NOT EXISTS `rate_limit_buckets` (
	`bucket_key` text PRIMARY KEY NOT NULL,
	`hits` integer DEFAULT 0 NOT NULL,
	`reset_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `rate_limit_buckets_reset_at_idx` ON `rate_limit_buckets` (`reset_at`);
