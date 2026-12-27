CREATE TABLE `telegram_chats` (
	`phone` text PRIMARY KEY NOT NULL,
	`chat_id` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `telegram_chats_chat_id_unique` ON `telegram_chats` (`chat_id`);