CREATE TABLE `confirmation_codes` (
	`employee_id` integer NOT NULL,
	`contact` text NOT NULL,
	`contact_value` text NOT NULL,
	`code_hash` text NOT NULL,
	`failed_attempts` integer NOT NULL,
	`expires_at` integer NOT NULL,
	PRIMARY KEY(`employee_id`, `contact`),
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
