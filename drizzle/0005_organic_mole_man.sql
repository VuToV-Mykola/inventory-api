CREATE TABLE `movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`product_id` integer NOT NULL,
	`type` text NOT NULL,
	`quantity_thousandths` integer NOT NULL,
	`comment` text,
	`employee_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	`idempotency_key` text NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `movements_idempotency_key_unique` ON `movements` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `movements_product_id_index` ON `movements` (`product_id`);