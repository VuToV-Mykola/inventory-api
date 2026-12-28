CREATE TABLE `reset_codes` (
	`employee_id` integer NOT NULL,
	`way` text NOT NULL,
	`code_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`administrator_id` integer,
	PRIMARY KEY(`employee_id`, `way`),
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`administrator_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reset_codes_code_hash_unique` ON `reset_codes` (`code_hash`);--> statement-breakpoint
DROP TABLE `password_resets`;