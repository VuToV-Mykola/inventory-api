import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { employees } from "../employees/schema.js";

export const products = sqliteTable("products", {
	id: integer().primaryKey({ autoIncrement: true }),
	name: text().notNull(),
	// Назва для порівняння: SQLite не враховує регістр лише латинських літер
	normalizedName: text("normalized_name").notNull().unique(),
	unit: text({ enum: ["piece", "kilogram", "litre", "metre"] }).notNull(),
	// Порожній час означає, що товар не в архіві
	archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
});

export type Product = typeof products.$inferSelect;

export const movements = sqliteTable(
	"movements",
	{
		id: integer().primaryKey({ autoIncrement: true }),
		productId: integer("product_id")
			.notNull()
			.references(() => products.id),
		type: text({ enum: ["receipt", "issue"] }).notNull(),
		// Цілі тисячні частки: суми дробових чисел були б неточними
		thousandths: integer("quantity_thousandths").notNull(),
		comment: text(),
		employeeId: integer("employee_id")
			.notNull()
			.references(() => employees.id),
		createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
		idempotencyKey: text("idempotency_key").notNull().unique(),
	},
	// Залишок і історію читають за товаром
	(table) => [index("movements_product_id_index").on(table.productId)],
);

export type Movement = typeof movements.$inferSelect;
