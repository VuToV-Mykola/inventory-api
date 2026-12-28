import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const employees = sqliteTable("employees", {
	id: integer().primaryKey({ autoIncrement: true }),
	firstName: text("first_name").notNull(),
	lastName: text("last_name").notNull(),
	username: text().notNull().unique(),
	email: text().notNull().unique(),
	phone: text().notNull().unique(),
	role: text({ enum: ["administrator", "manager", "worker"] }).notNull(),
	passwordHash: text("password_hash").notNull(),
	createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
	// Порожній час означає, що контакт не підтверджено
	emailConfirmedAt: integer("email_confirmed_at", { mode: "timestamp_ms" }),
	phoneConfirmedAt: integer("phone_confirmed_at", { mode: "timestamp_ms" }),
	// Акаунт Telegram, з яким підтверджено номер. Порожній, якщо номер підтвердили
	// до появи цього поля
	telegramUserId: integer("telegram_user_id"),
	// Порожній час означає, що працівник активний
	deactivatedAt: integer("deactivated_at", { mode: "timestamp_ms" }),
});

export type Employee = typeof employees.$inferSelect;
