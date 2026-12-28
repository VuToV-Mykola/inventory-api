import request from "supertest";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { expectDescribed } from "../../shared/testing/api-document.js";
import { startStockApp } from "../../shared/testing/stock-app.js";
import { password } from "../../shared/testing/test-app.js";

let shop: Awaited<ReturnType<typeof startStockApp>>;

beforeEach(async () => {
	shop = await startStockApp("documentation-auth");
});

afterEach(() => shop.close());

function signIn(secret: string) {
	return request(shop.app)
		.post("/auth/login")
		.send({ login: "olena-koval", password: secret });
}

function get(path: string) {
	return request(shop.app).get(path).set("Cookie", shop.administratorCookie);
}

function post(path: string, body?: object) {
	return request(shop.app)
		.post(path)
		.set("Cookie", shop.administratorCookie)
		.send(body);
}

describe("GET /health", () => {
	test("200 and 503 match the document", async () => {
		const healthy = await request(shop.app).get("/health");
		expectDescribed(healthy, "GET /health", 200);

		shop.db.$client.close();
		const broken = await request(shop.app).get("/health");
		expectDescribed(broken, "GET /health", 503);
	});
});

describe("POST /auth/login", () => {
	test("200, 400 and 401 match the document", async () => {
		expectDescribed(await signIn(password), "POST /auth/login", 200);
		expectDescribed(await signIn(""), "POST /auth/login", 400);
		expectDescribed(await signIn("wrong password"), "POST /auth/login", 401);
	});

	test("429 matches the document", async () => {
		for (let attempt = 0; attempt < 10; attempt += 1) {
			expect((await signIn("wrong password")).status).toBe(401);
		}

		expectDescribed(await signIn(password), "POST /auth/login", 429);
	});

	test("413 and 415 match the document", async () => {
		const large = await signIn("a".repeat(200_000));
		expectDescribed(large, "POST /auth/login", 413);

		const encoded = await signIn(password).set("Content-Encoding", "unknown");
		expectDescribed(encoded, "POST /auth/login", 415);
	});
});

describe("GET /auth/me", () => {
	test("200 matches the document", async () => {
		expectDescribed(await get("/auth/me"), "GET /auth/me", 200);
	});

	test("401 without a session matches the document", async () => {
		const response = await request(shop.app).get("/auth/me");

		expectDescribed(response, "GET /auth/me", 401);
	});

	test("a field that is not described is noticed", async () => {
		const response = await get("/auth/me");
		response.body.passwordHash = "hash";

		expect(() => expectDescribed(response, "GET /auth/me", 200)).toThrow(
			"passwordHash",
		);
	});
});

describe("POST /auth/logout", () => {
	test("204 matches the document", async () => {
		expectDescribed(await post("/auth/logout"), "POST /auth/logout", 204);
	});
});

describe("POST /auth/password", () => {
	test("204 and 400 match the document", async () => {
		const change = {
			currentPassword: password,
			newPassword: "a brand new passphrase",
		};

		const changed = await post("/auth/password", change);
		expectDescribed(changed, "POST /auth/password", 204);
		const refused = await post("/auth/password", change);
		expectDescribed(refused, "POST /auth/password", 400);
	});
});
