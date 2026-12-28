import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, beforeEach, expect, test } from "vitest";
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
let firstAdministrator: string;

const wrongRole = {
	error: { message: "Your role does not allow this action" },
};

beforeEach(async () => {
	connection = await createTestDatabase("access");
	services = await startContactServices(connection.db);
	app = createApp({
		db: connection.db,
		logger: silentLogger,
		...services.senders,
	});
	firstAdministrator = await signIn("olena-koval");
});

afterEach(async () => {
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

const petro = {
	firstName: "Petro",
	lastName: "Bondar",
	username: "petro",
	email: "petro@example.com",
	phone: "+380501112233",
	password,
};

// Повертає сесію працівника, який ще не підтвердив контактів
async function registerPetro(role: string) {
	const response = await request(app)
		.post("/employees")
		.set("Cookie", firstAdministrator)
		.send({ ...petro, role });
	expect(response.status).toBe(201);
	return signIn("petro");
}

function get(path: string, cookie: string) {
	return request(app).get(path).set("Cookie", cookie);
}

function changePetro(contacts: object) {
	return request(app)
		.patch("/employees/2/contacts")
		.set("Cookie", firstAdministrator)
		.send(contacts);
}

test("a new employee can work right after the first sign-in", async () => {
	const registration = await request(app)
		.post("/employees")
		.set("Cookie", firstAdministrator)
		.send({ ...petro, role: "worker" });
	expect(registration.status).toBe(201);

	const login = await request(app)
		.post("/auth/login")
		.send({ login: "petro", password });
	expect(login.status).toBe(200);
	expect(login.body).toMatchObject({
		emailConfirmed: false,
		phoneConfirmed: false,
	});

	const products = await get("/products", sessionCookie(login));
	expect(products.status).toBe(200);
});

const maria = {
	firstName: "Maria",
	lastName: "Shevchenko",
	username: "maria",
	email: "maria@example.com",
	phone: "+380502223344",
	role: "worker",
	password,
};

const product = { name: "Чашка", unit: "piece" };

// Працівник 1 – перший адміністратор
const actions = {
	"list employees": ["get", "/employees", {}],
	"register an employee": ["post", "/employees", maria],
	"correct an employee": ["patch", "/employees/1", { firstName: "Olha" }],
	"change a role": ["patch", "/employees/1", { role: "manager" }],
	"correct contacts": [
		"patch",
		"/employees/1/contacts",
		{ email: "new@example.com" },
	],
	"deactivate an employee": ["post", "/employees/1/deactivate", {}],
	"activate an employee": ["post", "/employees/1/activate", {}],
	"add a product": ["post", "/products", product],
	"record a receipt": ["post", "/products/1/receipts", { quantity: 1 }],
} as const;

test.each([
	["administrator", "list employees", 200],
	["administrator", "register an employee", 201],
	["administrator", "correct an employee", 200],
	["administrator", "change a role", 200],
	["administrator", "correct contacts", 200],
	["administrator", "deactivate an employee", 200],
	["administrator", "activate an employee", 200],
	["administrator", "add a product", 201],
	["administrator", "record a receipt", 201],
	["manager", "list employees", 200],
	["manager", "register an employee", 403],
	["manager", "correct an employee", 403],
	["manager", "change a role", 403],
	["manager", "correct contacts", 403],
	["manager", "deactivate an employee", 403],
	["manager", "activate an employee", 403],
	["manager", "add a product", 201],
	["manager", "record a receipt", 201],
	["worker", "list employees", 403],
	["worker", "register an employee", 403],
	["worker", "correct an employee", 403],
	["worker", "change a role", 403],
	["worker", "correct contacts", 403],
	["worker", "deactivate an employee", 403],
	["worker", "activate an employee", 403],
	["worker", "add a product", 403],
	["worker", "record a receipt", 201],
] as const)(
	"only the role decides without confirmed contacts: %s, %s, %i",
	async (role, action, status) => {
		const cookie = await registerPetro(role);
		if (action === "record a receipt") {
			const addition = await request(app)
				.post("/products")
				.set("Cookie", firstAdministrator)
				.send(product);
			expect(addition.status).toBe(201);
		}
		const [method, path, body] = actions[action];

		const response = await request(app)
			[method](path)
			.set("Cookie", cookie)
			.set("Idempotency-Key", randomUUID())
			.send(body);

		expect(response.status).toBe(status);
		if (status === 403) expect(response.body).toEqual(wrongRole);
	},
);

test("an employee can change their password without confirmed contacts", async () => {
	const cookie = await registerPetro("worker");
	const newPassword = "new secret passphrase";

	const change = await request(app)
		.post("/auth/password")
		.set("Cookie", cookie)
		.send({ currentPassword: password, newPassword });

	expect(change.status).toBe(204);
	const login = await request(app)
		.post("/auth/login")
		.send({ login: "petro", password: newPassword });
	expect(login.status).toBe(200);
});

test.each([{ email: "new@example.com" }, { phone: "+380509998877" }])(
	"access continues in the same session after a contact change: %j",
	async (contacts) => {
		const cookie = await registerPetro("manager");
		await services.confirmContacts(app, cookie);

		const change = await changePetro(contacts);

		expect(change.status).toBe(200);
		expect((await get("/employees", cookie)).status).toBe(200);
	},
);

test.each(["administrator", "manager", "worker"])(
	"an unknown address responds 404 to the role %s",
	async (role) => {
		const response = await get("/unknown", await registerPetro(role));

		expect(response.status).toBe(404);
	},
);

test("an unknown address responds 401 without a session", async () => {
	expect((await get("/unknown", "")).status).toBe(401);
});

test("the first administrator can confirm both contacts", async () => {
	await services.confirmContacts(app, firstAdministrator);

	const me = await get("/auth/me", firstAdministrator);
	expect(me.body).toMatchObject({ emailConfirmed: true, phoneConfirmed: true });
});
