import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { expectDescribed } from "../../shared/testing/api-document.js";
import { startStockApp } from "../../shared/testing/stock-app.js";

let shop: Awaited<ReturnType<typeof startStockApp>>;

beforeEach(async () => {
	shop = await startStockApp("documentation-stock");
});

afterEach(() => shop.close());

function send(
	method: "get" | "post" | "patch",
	path: string,
	body?: object,
	cookie = shop.administratorCookie,
) {
	return request(shop.app)[method](path).set("Cookie", cookie).send(body);
}

const sugar = { name: "Цукор", unit: "kilogram" };

// Єдиний товар у базі, тому його id завжди 1
function addSugar() {
	return shop.post("/products", shop.administratorCookie, sugar);
}

describe("POST /products", () => {
	test("201 and 409 match the document", async () => {
		const added = await send("post", "/products", sugar);
		expectDescribed(added, "POST /products", 201);
		const repeated = await send("post", "/products", sugar);
		expectDescribed(repeated, "POST /products", 409);
	});

	test("403 for a worker matches the document", async () => {
		const cookie = await shop.register("petro", "worker");

		const response = await send("post", "/products", sugar, cookie);

		expectDescribed(response, "POST /products", 403);
	});
});

describe("GET /products", () => {
	test("200 matches the document", async () => {
		await addSugar();

		const response = await send("get", "/products?limit=5");

		expect(response.body.products).toHaveLength(1);
		expectDescribed(response, "GET /products", 200);
	});
});

describe("GET /products/{id}", () => {
	test("200 and 404 match the document", async () => {
		await addSugar();

		const found = await send("get", "/products/1");
		expectDescribed(found, "GET /products/{id}", 200);
		const unknown = await send("get", "/products/2");
		expectDescribed(unknown, "GET /products/{id}", 404);
	});
});

describe("PATCH /products/{id}", () => {
	test("200 matches the document", async () => {
		await addSugar();

		const response = await send("patch", "/products/1", { name: "Мед" });

		expectDescribed(response, "PATCH /products/{id}", 200);
	});
});

describe("POST /products/{id}/archive and /restore", () => {
	test("200 matches the document", async () => {
		await addSugar();

		const archived = await send("post", "/products/1/archive");
		expect(archived.body.archived).toBe(true);
		expectDescribed(archived, "POST /products/{id}/archive", 200);
		const restored = await send("post", "/products/1/restore");
		expect(restored.body.archived).toBe(false);
		expectDescribed(restored, "POST /products/{id}/restore", 200);
	});
});

describe.each(["receipts", "issues"])("POST /products/{id}/%s", (path) => {
	const operation = `POST /products/{id}/${path}`;

	function record(movement: object, key: string) {
		return send("post", `/products/1/${path}`, movement).set(
			"Idempotency-Key",
			key,
		);
	}

	beforeEach(async () => {
		await addSugar();
		await shop.post("/products/1/receipts", shop.administratorCookie, {
			quantity: 5,
		});
	});

	test("201, 200 and 409 for one key match the document", async () => {
		const key = randomUUID();
		const movement = { quantity: 1.5, comment: "Ринок" };

		const recorded = await record(movement, key);
		expectDescribed(recorded, operation, 201);
		const repeated = await record(movement, key);
		expectDescribed(repeated, operation, 200);
		const misused = await record({ quantity: 2 }, key);
		expectDescribed(misused, operation, 409);
	});

	test("201 without a comment matches the document", async () => {
		const response = await record({ quantity: 2 }, randomUUID());

		expect(response.body.comment).toBeNull();
		expectDescribed(response, operation, 201);
	});
});

describe("GET /products/{id}/movements", () => {
	test("200 matches the document", async () => {
		await addSugar();
		for (const [path, comment] of [
			["receipts", "Ринок"],
			["issues", undefined],
		]) {
			await shop.post(`/products/1/${path}`, shop.administratorCookie, {
				quantity: 0.125,
				comment,
			});
		}

		const response = await send("get", "/products/1/movements");

		expect(response.body.movements).toHaveLength(2);
		expectDescribed(response, "GET /products/{id}/movements", 200);
	});
});
