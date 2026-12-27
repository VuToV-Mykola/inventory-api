import {
	integer,
	primaryKey,
	sqliteTable,
	text,
} from "drizzle-orm/sqlite-core";
import { employees } from "../employees/schema.js";

export const sessions = sqliteTable("sessions", {
	tokenHash: text("token_hash").primaryKey(),
	employeeId: integer("employee_id")
		.notNull()
		.references(() => employees.id),
	createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
	expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

export const passwordResets = sqliteTable("password_resets", {
	// Первинний ключ: у працівника не більше одного посилання, новий запит замінює попереднє
	employeeId: integer("employee_id")
		.primaryKey()
		.references(() => employees.id),
	tokenHash: text("token_hash").notNull().unique(),
	expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

// Бот не може знайти чат за номером, тому пам'ятає, хто поділився яким номером.
// Номер не обов'язково належить працівнику: його контакт можуть виправити пізніше
export const telegramChats = sqliteTable("telegram_chats", {
	phone: text().primaryKey(),
	chatId: integer("chat_id").notNull().unique(),
});

export const contactTypes = ["email", "phone"] as const;
export type ContactType = (typeof contactTypes)[number];

export const confirmationCodes = sqliteTable(
	"confirmation_codes",
	{
		employeeId: integer("employee_id")
			.notNull()
			.references(() => employees.id),
		contact: text({ enum: contactTypes }).notNull(),
		// Код підтверджує лише те значення, на яке його надіслано
		contactValue: text("contact_value").notNull(),
		codeHash: text("code_hash").notNull(),
		failedAttempts: integer("failed_attempts").notNull(),
		expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
	},
	// Не більше одного коду на контакт: новий запит замінює попередній
	(table) => [primaryKey({ columns: [table.employeeId, table.contact] })],
);
