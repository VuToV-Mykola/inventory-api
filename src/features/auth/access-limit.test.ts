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

const unconfirmedContacts = {
	error: { message: "Confirm your email and phone number first" },
};

beforeEach(async () => {
	connection = await createTestDatabase("access-limit");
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

async function registerPetro(role: string) {
	const response = await request(app)
		.post("/employees")
		.set("Cookie", firstAdministrator)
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

function listEmployees(cookie: string) {
	return request(app).get("/employees").set("Cookie", cookie);
}

test.each([
	["get", "/employees"],
	["post", "/employees"],
	["patch", "/employees/1/contacts"],
	["post", "/employees/1/deactivate"],
	["post", "/employees/1/activate"],
	["post", "/auth/password"],
	["get", "/unknown"],
] as const)(
	"an administrator with unconfirmed contacts is refused: %s %s",
	async (method, path) => {
		const cookie = await registerPetro("administrator");

		const response = await request(app)[method](path).set("Cookie", cookie);

		expect(response.status).toBe(403);
		expect(response.body).toEqual(unconfirmedContacts);
	},
);

test("a worker learns about the contacts first and about the role afterwards", async () => {
	const cookie = await registerPetro("worker");
	expect((await listEmployees(cookie)).body).toEqual(unconfirmedContacts);

	await services.confirmContacts(app, cookie);

	const response = await listEmployees(cookie);
	expect(response.status).toBe(403);
	expect(response.body).toEqual({
		error: { message: "Your role does not allow this action" },
	});
});

test("the current employee and sign-out stay available", async () => {
	const cookie = await registerPetro("worker");

	const me = await request(app).get("/auth/me").set("Cookie", cookie);
	const signOut = await request(app).post("/auth/logout").set("Cookie", cookie);

	expect(me.status).toBe(200);
	expect(me.body).toMatchObject({
		emailConfirmed: false,
		phoneConfirmed: false,
	});
	expect(signOut.status).toBe(204);
});

test.each([
	["confirmEmail", "confirmPhone"],
	["confirmPhone", "confirmEmail"],
] as const)(
	"access opens in the same session only after both: %s, %s",
	async (first, second) => {
		const cookie = await registerPetro("manager");

		await services[first](app, cookie);
		const half = await listEmployees(cookie);
		expect(half.status).toBe(403);
		expect(half.body).toEqual(unconfirmedContacts);

		await services[second](app, cookie);
		expect((await listEmployees(cookie)).status).toBe(200);
	},
);

test.each([{ email: "new@example.com" }, { phone: "+380509998877" }])(
	"access is limited again after a contact change: %j",
	async (contacts) => {
		const cookie = await registerPetro("manager");
		await services.confirmContacts(app, cookie);
		expect((await listEmployees(cookie)).status).toBe(200);

		const change = await request(app)
			.patch("/employees/2/contacts")
			.set("Cookie", firstAdministrator)
			.send(contacts);
		expect(change.status).toBe(200);

		const response = await listEmployees(cookie);
		expect(response.status).toBe(403);
		expect(response.body).toEqual(unconfirmedContacts);
	},
);

test("the first administrator is not limited and can confirm both contacts", async () => {
	expect((await listEmployees(firstAdministrator)).status).toBe(200);

	await services.confirmContacts(app, firstAdministrator);

	const me = await request(app)
		.get("/auth/me")
		.set("Cookie", firstAdministrator);
	expect(me.body).toMatchObject({ emailConfirmed: true, phoneConfirmed: true });
	expect((await listEmployees(firstAdministrator)).status).toBe(200);
});
