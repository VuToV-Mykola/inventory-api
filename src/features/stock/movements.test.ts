import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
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
let workerCookie: string;

const petro = { id: 2, firstName: "Petro", lastName: "Bondar" };

// Товари з beforeEach
const sugar = 1;
const cups = 2;

beforeEach(async () => {
	connection = await createTestDatabase("movements");
	services = await startContactServices(connection.db);
	app = createApp({
		db: connection.db,
		logger: silentLogger,
		...services.senders,
	});
	administratorCookie = await signIn("olena-koval");
	await register("petro", "worker");
	workerCookie = await signInConfirmed("petro");
	await add({ name: "Цукор", unit: "kilogram" });
	await add({ name: "Чашка", unit: "piece" });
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

async function signInConfirmed(login: string) {
	const cookie = await signIn(login);
	await services.confirmContacts(app, cookie);
	return cookie;
}

async function register(username: "petro" | "maria", role: string) {
	const person = {
		petro: { ...petro, phone: "+380501112233" },
		maria: {
			firstName: "Maria",
			lastName: "Shevchenko",
			phone: "+380502223344",
		},
	}[username];
	const response = await request(app)
		.post("/employees")
		.set("Cookie", administratorCookie)
		.send({
			...person,
			username,
			email: `${username}@example.com`,
			role,
			password,
		});
	expect(response.status).toBe(201);
}

async function add(product: object) {
	const response = await request(app)
		.post("/products")
		.set("Cookie", administratorCookie)
		.send(product);
	expect(response.status).toBe(201);
}

interface Sender {
	key?: string;
	cookie?: string;
}

function record(
	path: "receipts" | "issues",
	product: number | string,
	movement: object,
	{ key = randomUUID(), cookie = workerCookie }: Sender = {},
) {
	return request(app)
		.post(`/products/${product}/${path}`)
		.set("Cookie", cookie)
		.set("Idempotency-Key", key)
		.send(movement);
}

function receive(product: number | string, movement: object, sender?: Sender) {
	return record("receipts", product, movement, sender);
}

function issue(product: number | string, movement: object, sender?: Sender) {
	return record("issues", product, movement, sender);
}

async function stockOf(product: number) {
	const response = await request(app)
		.get(`/products/${product}`)
		.set("Cookie", administratorCookie);
	expect(response.status).toBe(200);
	return response.body.stock;
}

function setDeactivatedAt(id: number, deactivatedAt: Date | null) {
	connection.db
		.update(employees)
		.set({ deactivatedAt })
		.where(eq(employees.id, id))
		.run();
}

// Між перевіркою сесії та транзакцією може виконатися інший запит
function deactivatePetroBeforeTransaction() {
	const transaction = connection.db.transaction.bind(connection.db);
	vi.spyOn(connection.db, "transaction").mockImplementationOnce((...args) => {
		setDeactivatedAt(petro.id, new Date());
		return transaction(...args);
	});
}

describe("receipt", () => {
	test("returns the movement with its author", async () => {
		const before = Date.now();
		const response = await receive(sugar, {
			quantity: 1.5,
			comment: " Rynok ",
		});
		const after = Date.now();

		expect(response.status).toBe(201);
		expect(response.body).toEqual({
			id: 1,
			type: "receipt",
			quantity: 1.5,
			comment: "Rynok",
			createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
			employee: petro,
		});
		const createdAt = Date.parse(response.body.createdAt);
		expect(createdAt).toBeGreaterThanOrEqual(before);
		expect(createdAt).toBeLessThanOrEqual(after);
	});

	test("raises the stock level of its product only", async () => {
		await receive(sugar, { quantity: 5 });
		await receive(sugar, { quantity: 2 });

		expect(await stockOf(sugar)).toBe(7);
		const list = await request(app)
			.get("/products")
			.set("Cookie", workerCookie);
		expect(
			list.body.products.map(({ stock }: { stock: number }) => stock),
		).toEqual([7, 0]);
	});

	test("adds fractional quantities exactly", async () => {
		await receive(sugar, { quantity: 0.1 });
		await receive(sugar, { quantity: 0.2 });

		expect(await stockOf(sugar)).toBe(0.3);
	});

	// Множення на 1000 дає для частини цих значень неціле число
	test.each([0.001, 1.005, 1.1, 4.35, 999_999.999, 1_000_000])(
		"accepts the quantity %d",
		async (quantity) => {
			const response = await receive(sugar, { quantity });

			expect(response.status).toBe(201);
			expect(response.body.quantity).toBe(quantity);
			expect(await stockOf(sugar)).toBe(quantity);
		},
	);

	test.each([undefined, null, "1", 0, -1, 1_000_000.001, 1_000_001])(
		"refuses the quantity %j",
		async (quantity) => {
			const response = await receive(sugar, { quantity });

			expect(response.status).toBe(400);
			expect(Object.keys(response.body.error.fields)).toEqual(["quantity"]);
			expect(await stockOf(sugar)).toBe(0);
		},
	);

	test.each([
		["piece", 1.5, "Must be a whole number"],
		["kilogram", 1.0005, "Must have at most 3 decimal places"],
		["litre", 0.0001, "Must have at most 3 decimal places"],
		["metre", 2.12345, "Must have at most 3 decimal places"],
	])(
		"refuses for the unit %s the quantity %d",
		async (unit, quantity, message) => {
			await add({ name: "Товар", unit });

			const response = await receive(3, { quantity });

			expect(response.status).toBe(400);
			expect(response.body).toEqual({
				error: { message: "Invalid request", fields: { quantity: message } },
			});
			expect(await stockOf(3)).toBe(0);
		},
	);

	test.each(["litre", "metre"])(
		"accepts 3 decimal places for the unit %s",
		async (unit) => {
			await add({ name: "Товар", unit });

			expect((await receive(3, { quantity: 0.125 })).status).toBe(201);
			expect(await stockOf(3)).toBe(0.125);
		},
	);

	test.each([undefined, "", " \n "])(
		"has no comment when it is %j",
		async (comment) => {
			const response = await receive(cups, { quantity: 1, comment });

			expect(response.status).toBe(201);
			expect(response.body.comment).toBeNull();
		},
	);

	test("counts the length of the comment after trimming", async () => {
		const comment = "я".repeat(500);

		const longest = await receive(cups, {
			quantity: 1,
			comment: ` ${comment} `,
		});
		const tooLong = await receive(cups, {
			quantity: 1,
			comment: `${comment}я`,
		});

		expect(longest.body.comment).toBe(comment);
		expect(tooLong.status).toBe(400);
		expect(Object.keys(tooLong.body.error.fields)).toEqual(["comment"]);
	});

	test("ignores the author, time and type in the request", async () => {
		const response = await receive(cups, {
			quantity: 1,
			type: "issue",
			createdAt: "2000-01-01T00:00:00.000Z",
			employeeId: 1,
			employee: { id: 1 },
		});

		expect(response.status).toBe(201);
		expect(response.body).toMatchObject({ type: "receipt", employee: petro });
		expect(response.body.createdAt).not.toContain("2000-01-01");
	});

	test("is allowed for a manager", async () => {
		await register("maria", "manager");
		const cookie = await signInConfirmed("maria");

		const response = await receive(cups, { quantity: 1 }, { cookie });

		expect(response.status).toBe(201);
		expect(response.body.employee).toEqual({
			id: 3,
			firstName: "Maria",
			lastName: "Shevchenko",
		});
	});

	test("is refused for an administrator", async () => {
		const response = await receive(
			cups,
			{ quantity: 1 },
			{ cookie: administratorCookie },
		);

		expect(response.status).toBe(403);
		expect(response.body).toEqual({
			error: { message: "Your role does not allow this action" },
		});
		expect(await stockOf(cups)).toBe(0);
	});

	test("needs a session and confirmed contacts", async () => {
		await register("maria", "worker");
		const cookie = await signIn("maria");

		const anonymous = await receive(cups, { quantity: 1 }, { cookie: "" });
		const unconfirmed = await receive(cups, { quantity: 1 }, { cookie });

		expect(anonymous.status).toBe(401);
		expect(unconfirmed.status).toBe(403);
		expect(await stockOf(cups)).toBe(0);
	});

	test.each(["99", "0", "abc", "1e0"])(
		"does not find the product %s",
		async (id) => {
			const response = await receive(id, { quantity: 1 });

			expect(response.status).toBe(404);
			expect(response.body).toEqual({
				error: { message: "Product not found" },
			});
		},
	);

	// 401 має бути раніше за будь-який інший результат, навіть за 404
	test.each([cups, 99])(
		"is refused when the employee has just been deactivated: product %i",
		async (product) => {
			deactivatePetroBeforeTransaction();

			const response = await receive(product, { quantity: 1 });

			expect(response.status).toBe(401);
			expect(response.body).toEqual({ error: { message: "Unauthorized" } });
			expect(await stockOf(cups)).toBe(0);
		},
	);
});

describe("repeated request", () => {
	test("needs a key", async () => {
		const response = await request(app)
			.post(`/products/${cups}/receipts`)
			.set("Cookie", workerCookie)
			.send({ quantity: 1 });

		expect(response.status).toBe(400);
		expect(response.body).toEqual({
			error: {
				message: "Invalid request",
				fields: { "Idempotency-Key": "Must be a UUID" },
			},
		});
		expect(await stockOf(cups)).toBe(0);
	});

	test("names a malformed key together with the invalid fields", async () => {
		const response = await receive(cups, { quantity: 0 }, { key: "abc" });

		expect(response.status).toBe(400);
		expect(Object.keys(response.body.error.fields).sort()).toEqual([
			"Idempotency-Key",
			"quantity",
		]);
	});

	test("returns the movement already recorded", async () => {
		const key = randomUUID();
		const movement = { quantity: 1.005, comment: "Rynok" };
		const first = await receive(sugar, movement, { key });

		const repeat = await receive(
			sugar,
			{ ...movement, comment: " Rynok " },
			{ key: key.toUpperCase() },
		);

		expect(first.status).toBe(201);
		expect(repeat.status).toBe(200);
		expect(repeat.body).toEqual(first.body);
		expect(await stockOf(sugar)).toBe(1.005);
	});

	test.each([
		["product", sugar, { quantity: 2, comment: "Rynok" }],
		["unknown product", 99, { quantity: 2, comment: "Rynok" }],
		["quantity", cups, { quantity: 3, comment: "Rynok" }],
		[
			"quantity that does not fit the unit",
			cups,
			{ quantity: 2.5, comment: "Rynok" },
		],
		["comment", cups, { quantity: 2, comment: "rynok" }],
		["missing comment", cups, { quantity: 2 }],
	])(
		"is refused with a different %s",
		async (_difference, product, movement) => {
			const key = randomUUID();
			await receive(cups, { quantity: 2, comment: "Rynok" }, { key });

			const response = await receive(product, movement, { key });

			expect(response.status).toBe(409);
			expect(response.body).toEqual({
				error: {
					message: "Idempotency-Key was already used for a different movement",
				},
			});
			expect(await stockOf(cups)).toBe(2);
			expect(await stockOf(sugar)).toBe(0);
		},
	);

	test("is refused with a different author", async () => {
		await register("maria", "manager");
		const cookie = await signInConfirmed("maria");
		const key = randomUUID();
		await receive(cups, { quantity: 2 }, { key });

		const response = await receive(cups, { quantity: 2 }, { key, cookie });

		expect(response.status).toBe(409);
		expect(await stockOf(cups)).toBe(2);
	});

	test("records one movement when both arrive at the same time", async () => {
		const key = randomUUID();

		const responses = await Promise.all([
			receive(cups, { quantity: 2 }, { key }),
			receive(cups, { quantity: 2 }, { key }),
		]);

		expect(responses.map(({ status }) => status).sort()).toEqual([200, 201]);
		expect(responses[0]?.body).toEqual(responses[1]?.body);
		expect(await stockOf(cups)).toBe(2);
	});

	test.each([
		["an invalid quantity", cups, 1.5, 400],
		["an unknown product", 99, 1, 404],
	])(
		"can use the key again after %s",
		async (_reason, product, quantity, status) => {
			const key = randomUUID();
			expect((await receive(product, { quantity }, { key })).status).toBe(
				status,
			);

			expect((await receive(cups, { quantity: 1 }, { key })).status).toBe(201);
			expect(await stockOf(cups)).toBe(1);
		},
	);

	test("is refused when the employee has just been deactivated", async () => {
		const key = randomUUID();
		await receive(cups, { quantity: 1 }, { key });
		deactivatePetroBeforeTransaction();

		const response = await receive(cups, { quantity: 1 }, { key });

		expect(response.status).toBe(401);
	});
});

describe("issue", () => {
	test("returns the movement and lowers the stock level", async () => {
		await receive(sugar, { quantity: 5 });

		const response = await issue(sugar, { quantity: 1.5, comment: " Sale " });

		expect(response.status).toBe(201);
		expect(response.body).toEqual({
			id: 2,
			type: "issue",
			quantity: 1.5,
			comment: "Sale",
			createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
			employee: petro,
		});
		expect(await stockOf(sugar)).toBe(3.5);
	});

	// Звичайне віднімання дає 0.09999999999999998
	test("subtracts fractional quantities exactly", async () => {
		await receive(sugar, { quantity: 0.3 });
		await issue(sugar, { quantity: 0.1 });
		await issue(sugar, { quantity: 0.1 });

		expect(await stockOf(sugar)).toBe(0.1);
	});

	test("can take the whole stock level", async () => {
		await receive(sugar, { quantity: 0.1 });
		await receive(sugar, { quantity: 0.2 });

		const response = await issue(sugar, { quantity: 0.3 });

		expect(response.status).toBe(201);
		expect(await stockOf(sugar)).toBe(0);
	});

	test.each([
		[1.005, 1.006],
		[3, 1_000_000],
	])("with the stock level %d is refused for %d", async (stock, quantity) => {
		await receive(sugar, { quantity: stock });

		const response = await issue(sugar, { quantity });

		expect(response.status).toBe(409);
		expect(response.body).toEqual({
			error: {
				message: "Not enough in stock",
				fields: { quantity: `Only ${stock} available` },
			},
		});
		expect(await stockOf(sugar)).toBe(stock);
	});

	test("does not count the stock of another product", async () => {
		await receive(sugar, { quantity: 5 });

		const response = await issue(cups, { quantity: 1 });

		expect(response.status).toBe(409);
		expect(response.body.error.fields).toEqual({
			quantity: "Only 0 available",
		});
	});

	test("succeeds only once when there is not enough for two at the same time", async () => {
		await receive(cups, { quantity: 5 });

		const responses = await Promise.all([
			issue(cups, { quantity: 3 }),
			issue(cups, { quantity: 3 }),
		]);

		expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
		expect(await stockOf(cups)).toBe(2);
	});

	test("returns the recorded movement for a repeat when the stock is used up", async () => {
		const key = randomUUID();
		await receive(cups, { quantity: 3 });
		const first = await issue(cups, { quantity: 3 }, { key });

		const repeat = await issue(cups, { quantity: 3 }, { key });

		expect(first.status).toBe(201);
		expect(repeat.status).toBe(200);
		expect(repeat.body).toEqual(first.body);
		expect(await stockOf(cups)).toBe(0);
	});

	test("does not accept the key of a receipt", async () => {
		const key = randomUUID();
		await receive(cups, { quantity: 3 }, { key });

		const response = await issue(cups, { quantity: 3 }, { key });

		expect(response.status).toBe(409);
		expect(response.body).toEqual({
			error: {
				message: "Idempotency-Key was already used for a different movement",
			},
		});
		expect(await stockOf(cups)).toBe(3);
	});

	test("can use the key again after a refusal for insufficient stock", async () => {
		const key = randomUUID();
		expect((await issue(cups, { quantity: 1 }, { key })).status).toBe(409);
		await receive(cups, { quantity: 1 });

		expect((await issue(cups, { quantity: 1 }, { key })).status).toBe(201);
		expect(await stockOf(cups)).toBe(0);
	});

	test("corrects a mistaken receipt, and a receipt corrects a mistaken issue", async () => {
		await receive(cups, { quantity: 50 });
		await issue(cups, { quantity: 45 });
		expect(await stockOf(cups)).toBe(5);

		await issue(cups, { quantity: 4 });
		await receive(cups, { quantity: 3 });
		expect(await stockOf(cups)).toBe(4);
	});

	test("names a missing key and every invalid field", async () => {
		const response = await issue(
			cups,
			{ quantity: 0, comment: "я".repeat(501) },
			{ key: "" },
		);

		expect(response.status).toBe(400);
		expect(Object.keys(response.body.error.fields).sort()).toEqual([
			"Idempotency-Key",
			"comment",
			"quantity",
		]);
	});

	// Залишку немає: неправильна кількість має бути раніше за 409
	test.each([
		[cups, 1.5],
		[sugar, 1.0005],
	])(
		"of the product %i is refused for the quantity %d",
		async (product, quantity) => {
			const response = await issue(product, { quantity });

			expect(response.status).toBe(400);
			expect(Object.keys(response.body.error.fields)).toEqual(["quantity"]);
		},
	);

	test("ignores the author, time and type in the request", async () => {
		await receive(cups, { quantity: 1 });

		const response = await issue(cups, {
			quantity: 1,
			type: "receipt",
			createdAt: "2000-01-01T00:00:00.000Z",
			employeeId: 1,
		});

		expect(response.body).toMatchObject({ type: "issue", employee: petro });
		expect(response.body.createdAt).not.toContain("2000-01-01");
	});

	test("is allowed for a manager", async () => {
		await register("maria", "manager");
		const cookie = await signInConfirmed("maria");
		await receive(cups, { quantity: 1 });

		const response = await issue(cups, { quantity: 1 }, { cookie });

		expect(response.status).toBe(201);
		expect(response.body.employee.id).toBe(3);
	});

	test("is refused for an administrator and without a session", async () => {
		await receive(cups, { quantity: 1 });

		const byAdministrator = await issue(
			cups,
			{ quantity: 1 },
			{ cookie: administratorCookie },
		);
		const anonymous = await issue(cups, { quantity: 1 }, { cookie: "" });

		expect(byAdministrator.status).toBe(403);
		expect(anonymous.status).toBe(401);
		expect(await stockOf(cups)).toBe(1);
	});

	test.each(["99", "abc"])("does not find the product %s", async (id) => {
		const response = await issue(id, { quantity: 1 });

		expect(response.status).toBe(404);
		expect(response.body).toEqual({ error: { message: "Product not found" } });
	});

	// Друга кількість завелика: 401 має бути раніше за 409
	test.each([1, 9])(
		"is refused when the employee has just been deactivated: quantity %i",
		async (quantity) => {
			await receive(cups, { quantity: 1 });
			deactivatePetroBeforeTransaction();

			const response = await issue(cups, { quantity });

			expect(response.status).toBe(401);
			expect(response.body).toEqual({ error: { message: "Unauthorized" } });
			expect(await stockOf(cups)).toBe(1);
		},
	);
});
