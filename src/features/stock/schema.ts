import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const products = sqliteTable("products", {
	id: integer().primaryKey({ autoIncrement: true }),
	name: text().notNull(),
	// Назва для порівняння: SQLite не враховує регістр лише латинських літер
	normalizedName: text("normalized_name").notNull().unique(),
	unit: text({ enum: ["piece", "kilogram", "litre", "metre"] }).notNull(),
});

export type Product = typeof products.$inferSelect;
