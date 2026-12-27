import { pino } from "pino";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createApp } from "../../app.js";
import {
	type DatabaseConnection,
	openDatabase,
} from "../../shared/db/database.js";

const logger = pino({ level: "silent" });

describe("GET /health", () => {
	let connection: DatabaseConnection;

	beforeEach(() => {
		connection = openDatabase("data/test/health.db");
	});

	afterEach(() => {
		connection.close();
	});

	test("responds 200 when the database answers", async () => {
		const app = createApp({ db: connection.db, logger });

		const response = await request(app).get("/health");

		expect(response.status).toBe(200);
		expect(response.body).toEqual({ status: "ok" });
	});

	test("responds 503 when the database is unavailable", async () => {
		const app = createApp({ db: connection.db, logger });
		connection.close();

		const response = await request(app).get("/health");

		expect(response.status).toBe(503);
		expect(response.body).toEqual({ status: "error" });
	});
});
