import express from "express";
import { pino } from "pino";
import request from "supertest";
import { expect, test } from "vitest";
import { createErrorHandler } from "./errors.js";

test("unexpected error responds 500 without leaking its message", async () => {
	const app = express();
	app.get("/broken", () => {
		throw new Error("secret detail");
	});
	app.use(createErrorHandler(pino({ level: "silent" })));

	const response = await request(app).get("/broken");

	expect(response.status).toBe(500);
	expect(response.body).toEqual({
		error: { message: "Internal server error" },
	});
});
