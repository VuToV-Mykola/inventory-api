import { pino } from "pino";
import request from "supertest";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createApp } from "./app.js";
import { type DatabaseConnection, openDatabase } from "./shared/db/database.js";

let connection: DatabaseConnection;

beforeEach(() => {
	connection = openDatabase("data/test/app.db");
});

afterEach(() => {
	connection.close();
});

test("unknown route responds 404 with a JSON error", async () => {
	const app = createApp({
		db: connection.db,
		logger: pino({ level: "silent" }),
	});

	const response = await request(app).get("/unknown");

	expect(response.status).toBe(404);
	expect(response.body).toEqual({ error: { message: "Not found" } });
});
