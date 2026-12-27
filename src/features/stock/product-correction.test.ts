import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import type { DatabaseConnection } from "../../shared/db/database.js";
import { startContactServices } from "../../shared/testing/contact-services.js";
import {
	createTestDatabase,
	password,
	sessionCookie,
	silentLogger,
} from "../../shared/testing/test-app.js";
import { employees } from "../employees/schema.js";

let connection: DatabaseConnection;
let services: Awaited<ReturnType<typeof startContactServices>>;
let app: ReturnType<typeof createApp>;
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
	connection = await createTestDatabase("product-correction");
	services = await startContactServices(connection.db);
	app = createApp({
		db: connection.db,
		logger: silentLogger,
		...services.senders,
	});
	administratorCookie = await signIn("olena-koval");
	managerCookie = await register("maria", "manager", "+380502223344");
	await services.confirmContacts(app, managerCookie);
	for (const { name, unit } of [sugar, salt]) {
		await post("/products", managerCookie, { name, unit });
	}
});

afterEach(async () => {
	vi.restoreAllMocks();
	await services.close();
	connection.close();
});

async function signIn(login: string) {
	const response = await request(app)
		.post("/auth/login")
		.send({ login, password });
	expect(response.status).toBe(200);
	return sessionCookie(response);
}

async function post(path: string, cookie: string, body: object) {
	const response = await request(app)
		.post(path)
		.set("Cookie", cookie)
		.set("Idempotency-Key", randomUUID())
		.send(body);
	expect(response.status).toBe(201);
}

async function register(username: string, role: string, phone: string) {
	await post("/employees", administratorCookie, {
		firstName: "Maria",
		lastName: "Shevchenko",
		username,
		email: `${username}@example.com`,
		phone,
		role,
		password,
	});
	return signIn(username);
}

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
	return post("/products/1/receipts", managerCookie, { quantity });
}

function issue(quantity: number) {
	return post("/products/1/issues", managerCookie, { quantity });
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
	const workerCookie = await register("petro", "worker", "+380501112233");

	const unconfirmed = await correct(1, { name: "Мед" }, workerCookie);
	await services.confirmContacts(app, workerCookie);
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

// Між перевіркою сесії та транзакцією може виконатися інший запит.
// 401 має бути раніше за 409 для зайнятої назви і за 404
test.each([
	[1, "Мед"],
	[1, "Сіль"],
	[99, "Мед"],
])(
	"is refused when the employee has just been deactivated: product %i, %s",
	async (id, name) => {
		const transaction = connection.db.transaction.bind(connection.db);
		vi.spyOn(connection.db, "transaction").mockImplementationOnce((...args) => {
			connection.db
				.update(employees)
				.set({ deactivatedAt: new Date() })
				.where(eq(employees.id, managerId))
				.run();
			return transaction(...args);
		});

		const response = await correct(id, { name });

		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: { message: "Unauthorized" } });
		expect(await open(1)).toEqual(sugar);
	},
);
