import request from "supertest";
import { afterEach, beforeEach, expect, test } from "vitest";
import { startStockApp } from "../../shared/testing/stock-app.js";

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
	shop = await startStockApp("product-correction");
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

async function open(id: number) {
	const response = await request(app)
		.get(`/products/${id}`)
		.set("Cookie", administratorCookie);
	expect(response.status).toBe(200);
	return response.body;
}

function receive(quantity: number) {
	return shop.post("/products/1/receipts", managerCookie, { quantity });
}

function issue(quantity: number) {
	return shop.post("/products/1/issues", managerCookie, { quantity });
}

test.each([
	[{ name: " Цукор білий " }, { name: "Цукор білий" }],
	[{ unit: "piece" }, { unit: "piece" }],
	[
		{ name: "Молоко", unit: "litre", sku: "MY-1" },
		{ name: "Молоко", unit: "litre" },
	],
])("changes only what is sent: %j", async (changes, expected) => {
	const response = await correct(1, changes);

	expect(response.status).toBe(200);
	expect(response.body).toEqual({ ...sugar, ...expected });
	expect(await open(1)).toEqual({ ...sugar, ...expected });
	expect(await open(2)).toEqual(salt);
});

test.each([{}, { sku: "MY-1" }])(
	"needs a name or a unit: %j",
	async (changes) => {
		const response = await correct(1, changes);

		expect(response.status).toBe(400);
		expect(response.body).toEqual({
			error: {
				message: "Invalid request",
				fields: {
					name: "Name or unit is required",
					unit: "Name or unit is required",
				},
			},
		});
	},
);

test("names both fields when the body is an array", async () => {
	const response = await correct(1, []);

	expect(response.status).toBe(400);
	expect(Object.keys(response.body.error.fields)).toEqual(["name", "unit"]);
});

test("names every invalid field and changes nothing", async () => {
	const both = await correct(1, { name: " ", unit: "gram" });
	const one = await correct(1, { name: "я".repeat(201), unit: "piece" });

	expect(both.status).toBe(400);
	expect(Object.keys(both.body.error.fields)).toEqual(["name", "unit"]);
	expect(one.status).toBe(400);
	expect(Object.keys(one.body.error.fields)).toEqual(["name"]);
	expect(await open(1)).toEqual(sugar);
});

test("is refused for the name of another product, together with a new unit", async () => {
	const response = await correct(1, { name: " СІЛЬ ", unit: "piece" });

	expect(response.status).toBe(409);
	expect(response.body).toEqual({
		error: {
			message: "Product cannot be changed",
			fields: { name: "Already taken" },
		},
	});
	expect(await open(1)).toEqual(sugar);
});

test("can change only letter case and spaces in the product's own name", async () => {
	const response = await correct(1, { name: "ЦУКОР" });

	expect(response.status).toBe(200);
	expect(response.body.name).toBe("ЦУКОР");
});

test("frees the earlier name and takes the new one", async () => {
	await correct(1, { name: "Мед" });

	expect((await correct(2, { name: "мед" })).status).toBe(409);
	expect((await correct(2, { name: "цукор" })).status).toBe(200);
});

test("refuses a new unit after a movement even without stock, and keeps the name", async () => {
	await receive(2);
	await issue(2);

	const response = await correct(1, { name: "Мед", unit: "litre" });

	expect(response.status).toBe(409);
	expect(response.body).toEqual({
		error: {
			message: "Product cannot be changed",
			fields: { unit: "Cannot be changed after the first movement" },
		},
	});
	expect(await open(1)).toEqual(sugar);
});

test("names both fields when both are refused", async () => {
	await receive(2);

	const response = await correct(1, { name: "Сіль", unit: "litre" });

	expect(response.status).toBe(409);
	expect(Object.keys(response.body.error.fields).sort()).toEqual([
		"name",
		"unit",
	]);
});

test("accepts a new name with the current unit after a movement and shows the stock level", async () => {
	await receive(1.5);

	const response = await correct(1, { name: "Мед", unit: "kilogram" });

	expect(response.status).toBe(200);
	expect(response.body).toEqual({ ...sugar, name: "Мед", stock: 1.5 });
});

test("does not count movements of another product", async () => {
	await receive(1);

	expect((await correct(2, { unit: "piece" })).status).toBe(200);
});

test("is allowed for an administrator", async () => {
	const response = await correct(1, { name: "Мед" }, administratorCookie);

	expect(response.status).toBe(200);
});

test("is refused for a worker, without confirmed contacts and without a session", async () => {
	const workerCookie = await shop.register("petro", "worker");

	const unconfirmed = await correct(1, { name: "Мед" }, workerCookie);
	await shop.confirmContacts(workerCookie);
	const worker = await correct(1, { name: "Мед" }, workerCookie);
	const anonymous = await correct(1, { name: "Мед" }, "");

	expect(unconfirmed.status).toBe(403);
	expect(unconfirmed.body.error.message).toBe(
		"Confirm your email and phone number first",
	);
	expect(worker.status).toBe(403);
	expect(worker.body.error.message).toBe(
		"Your role does not allow this action",
	);
	expect(anonymous.status).toBe(401);
	expect(await open(1)).toEqual(sugar);
});

test.each(["99", "0", "abc", "1e0"])(
	"does not find the product %s",
	async (id) => {
		const response = await correct(id, { name: "Мед" });

		expect(response.status).toBe(404);
		expect(response.body).toEqual({ error: { message: "Product not found" } });
	},
);

// 401 має бути раніше за 409 для зайнятої назви і за 404
test.each([
	[1, "Мед"],
	[1, "Сіль"],
	[99, "Мед"],
])(
	"is refused when the employee has just been deactivated: product %i, %s",
	async (id, name) => {
		shop.deactivateBeforeTransaction(managerId);

		const response = await correct(id, { name });

		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: { message: "Unauthorized" } });
		expect(await open(1)).toEqual(sugar);
	},
);
