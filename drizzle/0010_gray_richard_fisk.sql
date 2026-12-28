CREATE TABLE `mailbox_positions` (
	`host` text NOT NULL,
	`user` text NOT NULL,
	`uid_validity` integer NOT NULL,
	`last_uid` integer NOT NULL,
	PRIMARY KEY(`host`, `user`)
);
