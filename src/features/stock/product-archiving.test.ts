import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { startStockApp } from "../../shared/testing/stock-app.js";
import { products } from "./schema.js";

let shop: Awaited<ReturnType<typeof startStockApp>>;
let app: typeof shop.app;
let administratorCookie: string;
let managerCookie: string;

const managerId = 2;

// Товари з beforeEach
const sugar = {
	id: 1,
	sku: "P-000001",
	name: "Цукор",
	unit: "kilogram",
	archived: false,
	stock: 0,
};
const salt = { ...sugar, id: 2, sku: "P-000002", name: "Сіль" };

beforeEach(async () => {
	shop = await startStockApp("product-archiving");
	({ app, administratorCookie } = shop);
	managerCookie = await shop.registerConfirmed("maria", "manager");
	for (const { name, unit } of [sugar, salt]) {
		await shop.post("/products", managerCookie, { name, unit });
	}
});

afterEach(() => shop.close());

function correct(id: number | string, changes: object, cookie = managerCookie) {
	return request(app)
		.patch(`/products/${id}`)
		.set("Cookie", cookie)
		.send(changes);
}

function change(
	id: number | string,
	action: "archive" | "restore",
	cookie = managerCookie,
) {
	return request(app).post(`/products/${id}/${action}`).set("Cookie", cookie);
}

function archive(id: number | string, cookie?: string) {
	return change(id, "archive", cookie);
}

function restore(id: number | string, cookie?: string) {
	return change(id, "restore", cookie);
}

function get(path: string) {
	return request(app).get(path).set("Cookie", administratorCookie);
}

function move(path: "receipts" | "issues", quantity: number, key: string) {
	return request(app)
		.post(`/products/1/${path}`)
		.set("Cookie", managerCookie)
		.set("Idempotency-Key", key)
		.send({ quantity });
}

async function receive(quantity: number) {
	expect((await move("receipts", quantity, randomUUID())).status).toBe(201);
}

async function issue(quantity: number) {
	expect((await move("issues", quantity, randomUUID())).status).toBe(201);
}

async function names(query = "") {
	const response = await get(`/products${query}`);
	expect(response.status).toBe(200);
	return response.body.products.map(({ name }: { name: string }) => name);
}

// API не показує часу архівування
function archivedAt(id: number) {
	return shop.db
		.select({ archivedAt: products.archivedAt })
		.from(products)
		.where(eq(products.id, id))
		.get()?.archivedAt;
}

test("archives a product without stock and keeps its history", async () => {
	await receive(1.5);
	await issue(1.5);
	const history = (await get("/products/1/movements")).body;

	const response = await archive(1);

	expect(response.status).toBe(200);
	expect(response.body).toEqual({ ...sugar, archived: true });
	expect((await get("/products/1")).body).toEqual(response.body);
	expect((await get("/products/1/movements")).body).toEqual(history);
	expect(history.total).toBe(2);
});

test("does not archive a product in stock", async () => {
	await receive(0.001);

	const response = await archive(1);

	expect(response.status).toBe(409);
	expect(response.body).toEqual({
		error: { message: "Product is still in stock" },
	});
	expect((await get("/products/1")).body).toEqual({ ...sugar, stock: 0.001 });
});

test("never leaves an archived product in stock when a receipt arrives at the same time", async () => {
	const [archiving, receipt] = await Promise.all([
		archive(1),
		move("receipts", 1, randomUUID()),
	]);

	expect([
		[200, 409],
		[409, 201],
	]).toContainEqual([archiving.status, receipt.status]);
});

test("restores a product with the same SKU and history", async () => {
	await receive(2);
	await issue(2);
	const history = (await get("/products/1/movements")).body;
	await archive(1);

	const response = await restore(1);

	expect(response.status).toBe(200);
	expect(response.body).toEqual(sugar);
	expect((await get("/products/1/movements")).body).toEqual(history);
	expect(await names()).toEqual(["Цукор", "Сіль"]);
});

test("keeps the time of the first archiving when repeated", async () => {
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
	const first = await archive(1);
	const time = archivedAt(1);
	vi.setSystemTime(Date.now() + 60_000);

	const repeat = await archive(1);

	expect(time).toBeInstanceOf(Date);
	expect(repeat.status).toBe(200);
	expect(repeat.body).toEqual(first.body);
	expect(archivedAt(1)).toEqual(time);
});

test("changes nothing when a product that is not archived is restored", async () => {
	await receive(1);

	const response = await restore(1);

	expect(response.status).toBe(200);
	expect(response.body).toEqual({ ...sugar, stock: 1 });
	expect(archivedAt(1)).toBeNull();
});

test.each([
	["", ["Сіль"]],
	["?archived=false", ["Сіль"]],
	["?archived=true", ["Цукор"]],
])("filters the list with %j", async (query, expected) => {
	await archive(1);

	const response = await get(`/products${query}`);

	expect(response.body).toEqual({
		products: expected.map((name) => expect.objectContaining({ name })),
		page: 1,
		limit: 20,
		total: 1,
	});
});

test("counts pages of archived products only", async () => {
	await shop.post("/products", managerCookie, { name: "Мед", unit: "piece" });
	await archive(1);
	await archive(3);

	const response = await get("/products?archived=true&page=2&limit=1");

	expect(response.body).toMatchObject({
		products: [{ name: "Мед", archived: true }],
		page: 2,
		limit: 1,
		total: 2,
	});
});

test.each(["yes", "TRUE", "1", ""])("refuses archived=%j", async (value) => {
	const response = await get(`/products?archived=${value}`);

	expect(response.status).toBe(400);
	expect(response.body).toEqual({
		error: {
			message: "Invalid request",
			fields: { archived: "Must be true or false" },
		},
	});
});

test.each(["receipts", "issues"] as const)(
	"refuses %s of an archived product until it is restored",
	async (path) => {
		const key = randomUUID();
		await archive(1);

		const refused = await move(path, 1, key);

		expect(refused.status).toBe(409);
		expect(refused.body).toEqual({ error: { message: "Product is archived" } });
		expect((await get("/products/1/movements")).body.total).toBe(0);
		await restore(1);
		if (path === "issues") await receive(1);
		expect((await move(path, 1, key)).status).toBe(201);
	},
);

test("returns a movement recorded before archiving for a repeat", async () => {
	const key = randomUUID();
	await receive(1);
	const first = await move("issues", 1, key);
	await archive(1);

	const repeat = await move("issues", 1, key);

	expect(repeat.status).toBe(200);
	expect(repeat.body).toEqual(first.body);
});

test("keeps the name of an archived product taken", async () => {
	await archive(1);

	const addition = await request(app)
		.post("/products")
		.set("Cookie", managerCookie)
		.send({ name: "цукор", unit: "piece" });
	const correction = await correct(2, { name: "цукор" });

	expect(addition.status).toBe(409);
	expect(addition.body.error.fields).toEqual({ name: "Already taken" });
	expect(correction.status).toBe(409);
	expect(correction.body.error.fields).toEqual({ name: "Already taken" });
});

test("corrects an archived product under the same rules", async () => {
	await receive(1);
	await issue(1);
	await archive(1);
	await archive(2);

	const withMovements = await correct(1, { unit: "piece" });
	const withoutMovements = await correct(2, { name: "Мед", unit: "piece" });

	expect(withMovements.status).toBe(409);
	expect(Object.keys(withMovements.body.error.fields)).toEqual(["unit"]);
	expect(withoutMovements.status).toBe(200);
	expect(withoutMovements.body).toEqual({
		...salt,
		name: "Мед",
		unit: "piece",
		archived: true,
	});
});

describe.each(["archive", "restore"] as const)("%s", (action) => {
	test("is allowed for an administrator", async () => {
		expect((await change(1, action, administratorCookie)).status).toBe(200);
	});

	test("is refused for a worker, without confirmed contacts and without a session", async () => {
		if (action === "restore") await archive(1);
		const before = (await get("/products/1")).body;
		const workerCookie = await shop.register("petro", "worker");

		const unconfirmed = await change(1, action, workerCookie);
		await shop.confirmContacts(workerCookie);
		const worker = await change(1, action, workerCookie);
		const anonymous = await change(1, action, "");

		expect(unconfirmed.status).toBe(403);
		expect(worker.status).toBe(403);
		expect(worker.body.error.message).toBe(
			"Your role does not allow this action",
		);
		expect(anonymous.status).toBe(401);
		expect((await get("/products/1")).body).toEqual(before);
	});

	test.each(["99", "0", "abc", "1e0"])(
		"does not find the product %s",
		async (id) => {
			const response = await change(id, action);

			expect(response.status).toBe(404);
			expect(response.body).toEqual({
				error: { message: "Product not found" },
			});
		},
	);

	test.each([1, 99])(
		"is refused when the employee has just been deactivated: product %i",
		async (id) => {
			if (action === "restore") await archive(1);
			const before = (await get("/products/1")).body;
			shop.deactivateBeforeTransaction(managerId);

			const response = await change(id, action);

			expect(response.status).toBe(401);
			expect(response.body).toEqual({ error: { message: "Unauthorized" } });
			expect((await get("/products/1")).body).toEqual(before);
		},
	);
});
