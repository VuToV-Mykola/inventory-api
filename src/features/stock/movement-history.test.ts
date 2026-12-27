import { randomUUID } from "node:crypto";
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

let connection: DatabaseConnection;
let services: Awaited<ReturnType<typeof startContactServices>>;
let app: ReturnType<typeof createApp>;
let administratorCookie: string;
let workerCookie: string;

// Товари з beforeEach
const sugar = 1;
const cups = 2;

beforeEach(async () => {
	connection = await createTestDatabase("movement-history");
	services = await startContactServices(connection.db);
	app = createApp({
		db: connection.db,
		logger: silentLogger,
		...services.senders,
	});
	administratorCookie = await signIn("olena-koval");
	workerCookie = await register("petro", "worker", "+380501112233");
	await services.confirmContacts(app, workerCookie);
	await post("/products", administratorCookie, {
		name: "Цукор",
		unit: "kilogram",
	});
	await post("/products", administratorCookie, {
		name: "Чашка",
		unit: "piece",
	});
});

afterEach(async () => {
	vi.useRealTimers();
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
	return response.body;
}

async function register(username: string, role: string, phone: string) {
	await post("/employees", administratorCookie, {
		firstName: "Petro",
		lastName: "Bondar",
		username,
		email: `${username}@example.com`,
		phone,
		role,
		password,
	});
	return signIn(username);
}

function receive(product: number, quantity: number, comment?: string) {
	return post(`/products/${product}/receipts`, workerCookie, {
		quantity,
		comment,
	});
}

function issue(product: number, quantity: number, comment?: string) {
	return post(`/products/${product}/issues`, workerCookie, {
		quantity,
		comment,
	});
}

function history(product: number | string, query = "", cookie = workerCookie) {
	return request(app)
		.get(`/products/${product}/movements${query}`)
		.set("Cookie", cookie);
}

test("shows receipts and issues like the responses to their recording, newest first", async () => {
	const receipt = await receive(sugar, 1.005, "Rynok");
	const sale = await issue(sugar, 0.5);

	const response = await history(sugar);

	expect(response.status).toBe(200);
	expect(response.body).toEqual({
		movements: [sale, receipt],
		page: 1,
		limit: 20,
		total: 2,
	});
	expect(response.body.movements[0]).toMatchObject({
		type: "issue",
		quantity: 0.5,
		comment: null,
	});
	expect(response.body.movements[1]).toMatchObject({
		type: "receipt",
		quantity: 1.005,
		comment: "Rynok",
	});
});

test("keeps the order of recording when the times are equal", async () => {
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
	for (const quantity of [1, 2, 3]) await receive(cups, quantity);

	const { movements } = (await history(cups)).body;

	expect(
		movements.map(({ quantity }: { quantity: number }) => quantity),
	).toEqual([3, 2, 1]);
	expect(movements[0].createdAt).toBe(movements[2].createdAt);
});

test("shows only movements of the requested product", async () => {
	await receive(sugar, 5);

	const response = await history(cups);

	expect(response.status).toBe(200);
	expect(response.body).toEqual({
		movements: [],
		page: 1,
		limit: 20,
		total: 0,
	});
});

test.each([
	["?limit=2", [3, 2], { page: 1, limit: 2 }],
	["?page=2&limit=2", [1], { page: 2, limit: 2 }],
	["?page=3&limit=2", [], { page: 3, limit: 2 }],
])("returns the part for %s", async (query, quantities, page) => {
	await receive(sugar, 9);
	for (const quantity of [1, 2, 3]) await receive(cups, quantity);

	const response = await history(cups, query);

	expect(
		response.body.movements.map(
			({ quantity }: { quantity: number }) => quantity,
		),
	).toEqual(quantities);
	expect(response.body).toMatchObject({ ...page, total: 3 });
});

test("names every invalid page parameter", async () => {
	const response = await history(cups, "?page=0&limit=101");

	expect(response.status).toBe(400);
	expect(Object.keys(response.body.error.fields)).toEqual(["page", "limit"]);
});

test("keeps the author without contacts after their deactivation", async () => {
	await receive(cups, 1);
	const deactivation = await request(app)
		.post("/employees/2/deactivate")
		.set("Cookie", administratorCookie);
	expect(deactivation.status).toBe(200);

	const response = await history(cups, "", administratorCookie);

	expect(response.body.movements[0].employee).toEqual({
		id: 2,
		firstName: "Petro",
		lastName: "Bondar",
	});
});

test("is available to every role", async () => {
	await receive(cups, 1);
	const managerCookie = await register("maria", "manager", "+380502223344");
	await services.confirmContacts(app, managerCookie);

	for (const cookie of [administratorCookie, managerCookie, workerCookie]) {
		const response = await history(cups, "", cookie);
		expect(response.status).toBe(200);
		expect(response.body.total).toBe(1);
	}
});

test("needs a session and confirmed contacts", async () => {
	const unconfirmedCookie = await register("maria", "manager", "+380502223344");

	expect((await history(cups, "", "")).status).toBe(401);
	expect((await history(cups, "", unconfirmedCookie)).status).toBe(403);
});

test.each(["99", "0", "abc", "1e0"])(
	"does not find the product %s",
	async (id) => {
		const response = await history(id);

		expect(response.status).toBe(404);
		expect(response.body).toEqual({ error: { message: "Product not found" } });
	},
);

test.each(["post", "put", "patch", "delete"] as const)(
	"has no address that changes or deletes a movement: %s",
	async (method) => {
		const receipt = await receive(cups, 1);

		for (const path of [
			`/products/${cups}/movements`,
			`/products/${cups}/movements/${receipt.id}`,
			`/products/${cups}/receipts/${receipt.id}`,
		]) {
			const response = await request(app)
				[method](path)
				.set("Cookie", workerCookie)
				.set("Idempotency-Key", randomUUID())
				.send({ quantity: 2 });
			expect(response.status).toBe(404);
		}

		expect((await history(cups)).body.movements).toEqual([receipt]);
	},
);
