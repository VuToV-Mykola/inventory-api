import request from "supertest";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { startStockApp } from "../../shared/testing/stock-app.js";
import { administrator } from "../../shared/testing/test-app.js";
import { products } from "./schema.js";

let shop: Awaited<ReturnType<typeof startStockApp>>;
let app: typeof shop.app;
let administratorCookie: string;

beforeEach(async () => {
	shop = await startStockApp("products");
	({ app, administratorCookie } = shop);
});

afterEach(() => shop.close());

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

	// Мільйон товарів через API не додати, тому попередній id задаємо в базі
	test("does not cut an SKU longer than 6 digits", async () => {
		shop.db
			.insert(products)
			.values({
				id: 1_234_566,
				name: "Сіль",
				normalizedName: "сіль",
				unit: "piece",
			})
			.run();

		const response = await add(sugar);

		expect(response.body.sku).toBe("P-1234567");
		const found = await list("?search=p-1234567");
		expect(found.body.products).toEqual([response.body]);
	});

	test("names every field when the body is an array", async () => {
		const response = await add([]);

		expect(response.status).toBe(400);
		expect(Object.keys(response.body.error.fields)).toEqual(["name", "unit"]);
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
		const cookie = await shop.registerConfirmed("petro", "manager");

		expect((await add(sugar, cookie)).status).toBe(201);
	});

	test("is refused for a worker", async () => {
		const response = await add(
			sugar,
			await shop.registerConfirmed("petro", "worker"),
		);

		expect(response.status).toBe(403);
		expect(response.body).toEqual({
			error: { message: "Your role does not allow this action" },
		});
	});

	// Друга назва зайнята: 401 має бути раніше за 409
	test.each(["Сіль", "Цукор"])(
		"is refused when the employee has just been deactivated: %s",
		async (name) => {
			await add(sugar);
			shop.deactivateBeforeTransaction(administrator.id);

			const response = await add({ name, unit: "piece" });

			expect(response.status).toBe(401);
			expect(response.body).toEqual({ error: { message: "Unauthorized" } });
			shop.setDeactivatedAt(administrator.id, null);
			expect((await list()).body.total).toBe(1);
		},
	);
});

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
			const cookie = await shop.registerConfirmed("petro", role);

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
			const cookie = await shop.register("petro", "manager");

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
