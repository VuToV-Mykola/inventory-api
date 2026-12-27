import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { employees } from "../employees/schema.js";

export const sessions = sqliteTable("sessions", {
	tokenHash: text("token_hash").primaryKey(),
	employeeId: integer("employee_id")
		.notNull()
		.references(() => employees.id),
	createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
	expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});
