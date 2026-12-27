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

test.each(["/unknown", "/auth/me"])(
	"anonymous request to %s responds 401 with a JSON error",
	async (path) => {
		const app = createApp({
			db: connection.db,
			logger: pino({ level: "silent" }),
		});

		const response = await request(app).get(path);

		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: { message: "Unauthorized" } });
	},
);
