CREATE TABLE `handled_telegram_updates` (
	`bot_id` integer NOT NULL,
	`update_id` integer NOT NULL,
	`handled_at` integer NOT NULL,
	PRIMARY KEY(`bot_id`, `update_id`)
);
--> statement-breakpoint
ALTER TABLE `confirmation_codes` ADD `telegram_user_id` integer;--> statement-breakpoint
ALTER TABLE `employees` ADD `telegram_user_id` integer;