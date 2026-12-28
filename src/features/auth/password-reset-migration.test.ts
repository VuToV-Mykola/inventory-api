import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import request from "supertest";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createApp } from "../../app.js";
import {
	type DatabaseConnection,
	openDatabase,
} from "../../shared/db/database.js";
import { password, silentLogger } from "../../shared/testing/test-app.js";
import { hashPassword } from "../employees/password.js";
import { hashToken } from "./sessions.js";

const databasePath = "data/test/password-reset-migration.db";
const previousMigrations = "data/test/password-reset-previous-migrations";
// Остання міграція версії, у якій ще були посилання
const previousVersion = 7;
const sessionToken = "present-session";
const linkToken = "h3SCzYkVZTbCqXW0m2o9Yg7n8uJxkQpLr5tEwAaBcDe";

let connection: DatabaseConnection;

beforeEach(async () => {
	cpSync("drizzle", previousMigrations, { recursive: true });
	const journalPath = `${previousMigrations}/meta/_journal.json`;
	const journal = JSON.parse(readFileSync(journalPath, "utf8"));
	journal.entries = journal.entries.filter(
		({ idx }: { idx: number }) => idx <= previousVersion,
	);
	writeFileSync(journalPath, JSON.stringify(journal));

	connection = openDatabase(databasePath);
	migrate(connection.db, { migrationsFolder: previousMigrations });
	const now = Date.now();
	const later = now + 60 * 60 * 1000;
	const run = (sql: string, ...values: unknown[]) =>
		connection.db.$client.prepare(sql).run(...values);
	// Запити написано вручну: теперішня схема вже не описує попередню базу
	run(
		`INSERT INTO employees (id, first_name, last_name, username, email, phone, role, password_hash, created_at, email_confirmed_at)
		VALUES (1, 'Olena', 'Koval', 'olena-koval', 'olena@example.com', '+380671234567', 'administrator', ?, ?, ?)`,
		await hashPassword(password),
		now,
		now,
	);
	run(
		"INSERT INTO sessions (token_hash, employee_id, created_at, expires_at) VALUES (?, 1, ?, ?)",
		hashToken(sessionToken),
		now,
		later,
	);
	run(
		"INSERT INTO password_resets (employee_id, token_hash, expires_at) VALUES (1, ?, ?)",
		hashToken(linkToken),
		later,
	);
	run(
		"INSERT INTO confirmation_codes (employee_id, contact, contact_value, code_hash, failed_attempts, expires_at) VALUES (1, 'phone', '+380671234567', ?, 0, ?)",
		hashToken("123456"),
		later,
	);
	run(
		"INSERT INTO telegram_chats (phone, chat_id) VALUES ('+380671234567', 5)",
	);
	run(
		"INSERT INTO products (id, name, normalized_name, unit) VALUES (1, 'Цукор', 'цукор', 'piece')",
	);
	run(
		"INSERT INTO movements (product_id, type, quantity_thousandths, employee_id, created_at, idempotency_key) VALUES (1, 'receipt', 5000, 1, ?, 'key')",
		now,
	);
});

afterEach(() => {
	connection.close();
	rmSync(previousMigrations, { recursive: true });
});

function rows() {
	return [
		"employees",
		"sessions",
		"confirmation_codes",
		"telegram_chats",
		"products",
		"movements",
	].map((table) =>
		connection.db.$client.prepare(`SELECT * FROM ${table}`).all(),
	);
}

test("the migration deletes the reset links and keeps the passwords, sessions and other data", async () => {
	const before = rows();

	migrate(connection.db, { migrationsFolder: "drizzle" });

	expect(rows()).toMatchObject(before);
	const app = createApp({ db: connection.db, logger: silentLogger });
	const newPassword = "a brand new passphrase";
	const post = (path: string) => request(app).post(path);

	const formerBody = await post("/auth/password-reset/confirm").send({
		token: linkToken,
		newPassword,
	});
	expect(formerBody.status).toBe(401);
	const bearer = await post("/auth/password-reset/confirm")
		.set("Authorization", `Bearer ${linkToken}`)
		.send({ newPassword });
	expect(bearer.status).toBe(401);

	const cookie = `session=${sessionToken}`;
	const me = await request(app).get("/auth/me").set("Cookie", cookie);
	expect(me.status).toBe(200);
	expect(me.body).toMatchObject({ id: 1, emailConfirmed: true });
	const signIn = await post("/auth/login").send({
		login: "olena-koval",
		password,
	});
	expect(signIn.status).toBe(200);
	const confirmation = await post("/auth/contacts/phone/confirm")
		.set("Cookie", cookie)
		.send({ code: "123456" });
	expect(confirmation.status).toBe(200);
});
