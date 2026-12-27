import request from "supertest";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createApp } from "../../app.js";
import type { DatabaseConnection } from "../../shared/db/database.js";
import {
	createTestDatabase,
	password,
	sessionCookie,
	silentLogger,
} from "../../shared/testing/test-app.js";

let connection: DatabaseConnection;
let app: ReturnType<typeof createApp>;
let cookie: string;

const white = "Цукор білий";
const brown = "ЦУКОР  Коричневий";
const tea = "Green Tea";
const teaBag = "tea_bag 50%";
const all = [white, brown, tea, teaBag];

beforeEach(async () => {
	connection = await createTestDatabase("product-search");
	app = createApp({ db: connection.db, logger: silentLogger });
	const signIn = await request(app)
		.post("/auth/login")
		.send({ login: "olena-koval", password });
	expect(signIn.status).toBe(200);
	cookie = sessionCookie(signIn);
	for (const name of all) await add(name);
});

afterEach(() => {
	connection.close();
});

async function add(name: string) {
	const response = await request(app)
		.post("/products")
		.set("Cookie", cookie)
		.send({ name, unit: "piece" });
	expect(response.status).toBe(201);
}

function search(query: Record<string, string | string[]>) {
	return request(app).get("/products").query(query).set("Cookie", cookie);
}

function names(products: { name: string }[]) {
	return products.map(({ name }) => name);
}

test.each([
	["part of a name", "укор", [white, brown]],
	["another letter case in Cyrillic", "БІЛИЙ", [white]],
	["another letter case in Latin", "gREEN", [tea]],
	["extra spaces in the search", "  цукор \t білий ", [white]],
	["extra spaces in the name", "цукор коричневий", [brown]],
	["another Unicode form", "білии\u0306", [white]],
	["words in another order", "білий цукор", []],
	["words that do not stand together", "цукор й", []],
	["a part of the SKU", "000002", [brown]],
	["the SKU in lower case", "p-000003", [tea]],
	["the common part of all SKUs", "P-0000", all],
	["a percent sign", "%", [teaBag]],
	["an underscore", "_", [teaBag]],
	["a pattern of wildcards", "ц%р", []],
	["nothing", "", all],
	["only spaces", " \t ", all],
	["a text that no product has", "кава", []],
])("finds products by %s", async (_description, text, expected) => {
	const response = await search({ search: text });

	expect(response.status).toBe(200);
	expect(names(response.body.products)).toEqual(expected);
	expect(response.body).toMatchObject({
		page: 1,
		limit: 20,
		total: expected.length,
	});
});

test("works together with the archive filter and the pages", async () => {
	await add("Цукор тростинний");
	for (const id of [1, 5]) {
		const response = await request(app)
			.post(`/products/${id}/archive`)
			.set("Cookie", cookie);
		expect(response.status).toBe(200);
	}

	const current = await search({ search: "цукор" });
	const archived = await search({
		search: "цукор",
		archived: "true",
		page: "2",
		limit: "1",
	});

	expect(names(current.body.products)).toEqual([brown]);
	expect(current.body.total).toBe(1);
	expect(names(archived.body.products)).toEqual(["Цукор тростинний"]);
	expect(archived.body).toMatchObject({ page: 2, limit: 1, total: 2 });
});

test("accepts a search of 200 characters and refuses a longer one", async () => {
	const longest = await search({ search: "я".repeat(200) });
	const tooLong = await search({ search: "я".repeat(201) });

	expect(longest.status).toBe(200);
	expect(longest.body.total).toBe(0);
	expect(tooLong.status).toBe(400);
	expect(tooLong.body).toEqual({
		error: {
			message: "Invalid request",
			fields: { search: "Must have at most 200 characters" },
		},
	});
});

test("refuses a repeated parameter", async () => {
	const response = await search({ search: ["цукор", "tea"] });

	expect(response.status).toBe(400);
	expect(Object.keys(response.body.error.fields)).toEqual(["search"]);
});
