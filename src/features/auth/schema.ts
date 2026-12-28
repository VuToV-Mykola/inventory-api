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

// Бот не може знайти чат за номером, тому пам'ятає, хто поділився яким номером.
// Номер не обов'язково належить працівнику: його контакт можуть виправити пізніше
export const telegramChats = sqliteTable("telegram_chats", {
	phone: text().primaryKey(),
	chatId: integer("chat_id").notNull().unique(),
});

// Telegram може надіслати те саме повідомлення ще раз, наприклад після перезапуску
export const handledTelegramUpdates = sqliteTable(
	"handled_telegram_updates",
	{
		// Кожен бот має власні номери повідомлень
		botId: integer("bot_id").notNull(),
		updateId: integer("update_id").notNull(),
		handledAt: integer("handled_at", { mode: "timestamp_ms" }).notNull(),
	},
	(table) => [primaryKey({ columns: [table.botId, table.updateId] })],
);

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
		// Акаунт Telegram, якому надіслано код. Лише для номера телефону
		telegramUserId: integer("telegram_user_id"),
		codeHash: text("code_hash").notNull(),
		failedAttempts: integer("failed_attempts").notNull(),
		expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
	},
	// Не більше одного коду на контакт: новий запит замінює попередній
	(table) => [primaryKey({ columns: [table.employeeId, table.contact] })],
);

// Останній оброблений лист кожної поштової скриньки: той самий лист не має створити
// два коди, навіть після перезапуску
export const mailboxPositions = sqliteTable(
	"mailbox_positions",
	{
		host: text().notNull(),
		user: text().notNull(),
		// З новим значенням сервер нумерує листи заново
		uidValidity: integer("uid_validity").notNull(),
		lastUid: integer("last_uid").notNull(),
	},
	(table) => [primaryKey({ columns: [table.host, table.user] })],
);

// Як працівник отримав код: на підтверджений контакт або від адміністратора
export const resetCodeWays = [...contactTypes, "administrator"] as const;

export const resetCodes = sqliteTable(
	"reset_codes",
	{
		employeeId: integer("employee_id")
			.notNull()
			.references(() => employees.id),
		way: text({ enum: resetCodeWays }).notNull(),
		codeHash: text("code_hash").notNull().unique(),
		expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
		// Лише для коду від адміністратора: хто його видав
		administratorId: integer("administrator_id").references(() => employees.id),
	},
	// Не більше одного коду кожного способу
	(table) => [primaryKey({ columns: [table.employeeId, table.way] })],
);
