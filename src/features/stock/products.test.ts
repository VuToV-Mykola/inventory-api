import { eq } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import type { DatabaseConnection } from "../../shared/db/database.js";
import { startContactServices } from "../../shared/testing/contact-services.js";
import {
	administrator,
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

beforeEach(async () => {
	connection = await createTestDatabase("products");
	services = await startContactServices(connection.db);
	app = createApp({
		db: connection.db,
		logger: silentLogger,
		...services.senders,
	});
	administratorCookie = await signIn("olena-koval");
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

async function registerPetro(role: string) {
	const response = await request(app)
		.post("/employees")
		.set("Cookie", administratorCookie)
		.send({
			firstName: "Petro",
			lastName: "Bondar",
			username: "petro",
			email: "petro@example.com",
			phone: "+380501112233",
			role,
			password,
		});
	expect(response.status).toBe(201);
	return signIn("petro");
}

async function registerConfirmedPetro(role: string) {
	const cookie = await registerPetro(role);
	await services.confirmContacts(app, cookie);
	return cookie;
}

function add(product: object, cookie = administratorCookie) {
	return request(app).post("/products").set("Cookie", cookie).send(product);
}

function list(query = "", cookie = administratorCookie) {
	return request(app).get(`/products${query}`).set("Cookie", cookie);
}

function open(id: number | string, cookie = administratorCookie) {
	return request(app).get(`/products/${id}`).set("Cookie", cookie);
}

const sugar = { name: "Цукор", unit: "kilogram" };
const addedSugar = {
	id: 1,
	sku: "P-000001",
	name: "Цукор",
	unit: "kilogram",
	archived: false,
	stock: 0,
};

describe("addition", () => {
	test("returns the new product with an assigned SKU and no stock", async () => {
		const response = await add({ ...sugar, sku: "MY-1" });

		expect(response.status).toBe(201);
		expect(response.body).toEqual(addedSugar);
	});

	test("continues the SKU numbers", async () => {
		await add(sugar);

		const response = await add({ name: "Сіль", unit: "piece" });

		expect(response.body).toMatchObject({ id: 2, sku: "P-000002" });
	});

	test("names every missing field", async () => {
		const response = await add({});

		expect(response.status).toBe(400);
		expect(response.body).toEqual({
			error: {
				message: "Invalid request",
				fields: {
					name: "Required",
					unit: "Must be piece, kilogram, litre or metre",
				},
			},
		});
	});

	test.each([
		["name", " \t "],
		["name", "я".repeat(201)],
		["name", 5],
		["unit", "Kilogram"],
		["unit", "gram"],
	])("refuses an invalid %s: %j", async (field, value) => {
		const response = await add({ ...sugar, [field]: value });

		expect(response.status).toBe(400);
		expect(Object.keys(response.body.error.fields)).toEqual([field]);
	});

	test.each(["piece", "kilogram", "litre", "metre"])(
		"accepts the unit %s",
		async (unit) => {
			const response = await add({ ...sugar, unit });

			expect(response.status).toBe(201);
			expect(response.body.unit).toBe(unit);
		},
	);

	test("keeps the name as entered, only trimmed", async () => {
		const response = await add({ ...sugar, name: "  Цукор  БІЛИЙ " });

		expect(response.status).toBe(201);
		expect(response.body.name).toBe("Цукор  БІЛИЙ");
	});

	test("counts the length of the name after trimming", async () => {
		const name = "я".repeat(200);

		const response = await add({ ...sugar, name: ` ${name} ` });

		expect(response.status).toBe(201);
		expect(response.body.name).toBe(name);
	});

	// Останні пари: та сама літера одним символом Unicode і двома.
	// Для великої J̌ одного символу немає, а для малої ǰ він є
	test.each([
		["Цукор білий", " ЦУКОР \t білий "],
		["Green tea", "GREEN  Tea"],
		["Чай", "чаи\u0306"],
		["\u01f0", "J\u030c"],
	])("refuses the name of another product: %j and %j", async (taken, name) => {
		await add({ name: taken, unit: "piece" });

		const response = await add({ name, unit: "litre" });

		expect(response.status).toBe(409);
		expect(response.body).toEqual({
			error: {
				message: "Product already exists",
				fields: { name: "Already taken" },
			},
		});
	});

	test("accepts only one of two simultaneous additions of one name", async () => {
		const responses = await Promise.all([
			add(sugar),
			add({ ...sugar, name: "ЦУКОР" }),
		]);

		expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
	});

	test("is allowed for a manager", async () => {
		const cookie = await registerConfirmedPetro("manager");

		expect((await add(sugar, cookie)).status).toBe(201);
	});

	test("is refused for a worker", async () => {
		const response = await add(sugar, await registerConfirmedPetro("worker"));

		expect(response.status).toBe(403);
		expect(response.body).toEqual({
			error: { message: "Your role does not allow this action" },
		});
	});

	// Між перевіркою сесії та транзакцією може виконатися інший запит.
	// Друга назва зайнята: 401 має бути раніше за 409
	test.each(["Сіль", "Цукор"])(
		"is refused when the employee has just been deactivated: %s",
		async (name) => {
			await add(sugar);
			const transaction = connection.db.transaction.bind(connection.db);
			vi.spyOn(connection.db, "transaction").mockImplementationOnce(
				(...args) => {
					setDeactivatedAt(new Date());
					return transaction(...args);
				},
			);

			const response = await add({ name, unit: "piece" });

			expect(response.status).toBe(401);
			expect(response.body).toEqual({ error: { message: "Unauthorized" } });
			setDeactivatedAt(null);
			expect((await list()).body.total).toBe(1);
		},
	);
});

function setDeactivatedAt(deactivatedAt: Date | null) {
	connection.db
		.update(employees)
		.set({ deactivatedAt })
		.where(eq(employees.id, administrator.id))
		.run();
}

describe("product list", () => {
	test("is empty at first", async () => {
		const response = await list();

		expect(response.status).toBe(200);
		expect(response.body).toEqual({
			products: [],
			page: 1,
			limit: 20,
			total: 0,
		});
	});

	test.each([
		["", ["Цукор", "Сіль", "Борошно"], { page: 1, limit: 20 }],
		["?limit=2", ["Цукор", "Сіль"], { page: 1, limit: 2 }],
		["?page=2&limit=2", ["Борошно"], { page: 2, limit: 2 }],
		["?page=3&limit=2", [], { page: 3, limit: 2 }],
	])(
		"shows products in the order of addition for %j",
		async (query, names, page) => {
			for (const name of ["Цукор", "Сіль", "Борошно"]) {
				expect((await add({ ...sugar, name })).status).toBe(201);
			}

			const response = await list(query);

			expect(response.status).toBe(200);
			expect(
				response.body.products.map(({ name }: { name: string }) => name),
			).toEqual(names);
			expect(response.body).toMatchObject({ ...page, total: 3 });
		},
	);

	test("shows each product like the response to its addition", async () => {
		await add(sugar);

		expect((await list()).body.products).toEqual([addedSugar]);
	});

	test("names every invalid page parameter", async () => {
		const response = await list("?page=0&limit=101");

		expect(response.status).toBe(400);
		expect(Object.keys(response.body.error.fields)).toEqual(["page", "limit"]);
	});
});

describe("single product", () => {
	test("is returned by its id", async () => {
		await add(sugar);

		const response = await open(1);

		expect(response.status).toBe(200);
		expect(response.body).toEqual(addedSugar);
	});

	test.each(["99", "0", "abc", "1e0", "9".repeat(20)])(
		"is not found: %s",
		async (id) => {
			await add(sugar);

			const response = await open(id);

			expect(response.status).toBe(404);
			expect(response.body).toEqual({
				error: { message: "Product not found" },
			});
		},
	);
});

describe("access", () => {
	test.each(["manager", "worker"])(
		"the role %s can view products",
		async (role) => {
			await add(sugar);
			const cookie = await registerConfirmedPetro(role);

			expect((await list("", cookie)).body.products).toEqual([addedSugar]);
			expect((await open(1, cookie)).body).toEqual(addedSugar);
		},
	);

	test.each([
		["get", "/products"],
		["post", "/products"],
		["get", "/products/1"],
	] as const)(
		"needs a session and confirmed contacts: %s %s",
		async (method, path) => {
			await add(sugar);
			const cookie = await registerPetro("manager");

			const anonymous = await request(app)[method](path);
			const unconfirmed = await request(app)
				[method](path)
				.set("Cookie", cookie);

			expect(anonymous.status).toBe(401);
			expect(unconfirmed.status).toBe(403);
			expect(unconfirmed.body).toEqual({
				error: { message: "Confirm your email and phone number first" },
			});
		},
	);
});
