import { eq } from "drizzle-orm";
import { pino } from "pino";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createApp } from "../../app.js";
import type { DatabaseConnection } from "../../shared/db/database.js";
import {
	administrator,
	createTestDatabase,
	newEmployeeState,
	password,
	sessionCookie,
	silentLogger,
} from "../../shared/testing/test-app.js";
import { employees } from "./schema.js";

let connection: DatabaseConnection;
let app: ReturnType<typeof createApp>;
let administratorCookie: string;

beforeEach(async () => {
	connection = await createTestDatabase("employees");
	app = createApp({ db: connection.db, logger: silentLogger });
	administratorCookie = await signIn("olena-koval");
});

afterEach(() => {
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
	username: "Petro.Bondar",
	email: "Petro@Example.com",
	phone: "+380 (50) 111-22-33",
	role: "worker",
	password,
};

const registeredPetro = {
	id: 2,
	firstName: "Petro",
	lastName: "Bondar",
	username: "petro.bondar",
	email: "petro@example.com",
	phone: "+380501112233",
	role: "worker",
	...newEmployeeState,
};

const maria = {
	firstName: "Maria",
	lastName: "Shevchenko",
	username: "maria",
	email: "maria@example.com",
	phone: "+380502223344",
	role: "manager",
	password,
};

function register(employee: object, cookie = administratorCookie) {
	return request(app).post("/employees").set("Cookie", cookie).send(employee);
}

describe("registration", () => {
	test("returns the new employee without the password hash", async () => {
		const response = await register(petro);

		expect(response.status).toBe(201);
		expect(response.body).toEqual(registeredPetro);
	});

	test.each(["administrator", "manager", "worker"])(
		"lets an employee with the role %s sign in",
		async (role) => {
			expect((await register({ ...petro, role })).status).toBe(201);

			const me = await request(app)
				.get("/auth/me")
				.set("Cookie", await signIn("petro.bondar"));

			expect(me.status).toBe(200);
			expect(me.body.role).toBe(role);
		},
	);

	test("names every missing field", async () => {
		const response = await register({});

		expect(response.status).toBe(400);
		expect(response.body).toEqual({
			error: {
				message: "Invalid request",
				fields: {
					firstName: "Required",
					lastName: "Required",
					username: "Required",
					email: "Required",
					phone: "Required",
					role: "Must be administrator, manager or worker",
					password: "Required",
				},
			},
		});
	});

	test.each([
		["firstName", " "],
		["lastName", "a".repeat(101)],
		["username", "ab"],
		["username", "1petro"],
		["email", "petro"],
		["phone", "0501112233"],
		["role", "owner"],
		["password", "a".repeat(11)],
		["password", "a".repeat(129)],
	])("refuses an invalid %s", async (field, value) => {
		const response = await register({ ...petro, [field]: value });

		expect(response.status).toBe(400);
		expect(Object.keys(response.body.error.fields)).toEqual([field]);
	});

	test.each([
		["username", "PETRO.bondar"],
		["email", "PETRO@example.com"],
		["phone", "+38 050 111 22 33"],
	])("refuses a taken %s", async (field, value) => {
		await register(petro);

		const response = await register({ ...maria, [field]: value });

		expect(response.status).toBe(409);
		expect(response.body).toEqual({
			error: {
				message: "Employee already exists",
				fields: { [field]: "Already taken" },
			},
		});
	});

	// Дивимося в базу: до тікета 08 звільнення від підтвердження в API не видно
	test("does not exempt the employee from contact confirmation", async () => {
		const response = await register({ ...petro, confirmationExempt: true });

		expect(response.status).toBe(201);
		const saved = connection.db
			.select()
			.from(employees)
			.where(eq(employees.id, response.body.id))
			.get();
		expect(saved?.confirmationExempt).toBe(false);
	});

	test("names every taken field", async () => {
		await register(petro);

		const response = await register({ ...petro, username: "another" });

		expect(response.status).toBe(409);
		expect(response.body.error.fields).toEqual({
			email: "Already taken",
			phone: "Already taken",
		});
	});

	test("accepts only one of two simultaneous registrations", async () => {
		const responses = await Promise.all([register(petro), register(petro)]);

		const statuses = responses.map(({ status }) => status);
		expect(statuses.sort()).toEqual([201, 409]);
		const refused = responses.find(({ status }) => status === 409);
		expect(refused?.body.error.fields).toEqual({
			username: "Already taken",
			email: "Already taken",
			phone: "Already taken",
		});
	});

	test("does not write the password to the log", async () => {
		let log = "";
		app = createApp({
			db: connection.db,
			logger: pino({ level: "trace" }, { write: (line) => (log += line) }),
		});

		expect((await register(petro)).status).toBe(201);
		expect((await register(petro)).status).toBe(409);
		expect((await register({ ...maria, role: "owner" })).status).toBe(400);

		expect(log).toContain("/employees");
		expect(log).not.toContain(password);
	});

	test.each(["manager", "worker"])(
		"is refused for the role %s",
		async (role) => {
			await register({ ...petro, role });

			const response = await register(maria, await signIn("petro.bondar"));

			expect(response.status).toBe(403);
			expect(response.body).toEqual({
				error: { message: "Your role does not allow this action" },
			});
		},
	);
});

describe("employee list", () => {
	function list(query = "", cookie = administratorCookie) {
		return request(app).get(`/employees${query}`).set("Cookie", cookie);
	}

	test("shows all employees in the order of registration", async () => {
		await register(petro);
		await register(maria);

		const response = await list();

		expect(response.status).toBe(200);
		expect(response.body).toEqual({
			employees: [
				administrator,
				registeredPetro,
				{
					id: 3,
					firstName: "Maria",
					lastName: "Shevchenko",
					username: "maria",
					email: "maria@example.com",
					phone: "+380502223344",
					role: "manager",
					...newEmployeeState,
				},
			],
			page: 1,
			limit: 20,
			total: 3,
		});
	});

	// Рядок змінюємо напряму: адрес API для цих дій ще немає
	test("shows confirmed contacts and deactivated employees", async () => {
		await register(petro);
		connection.db
			.update(employees)
			.set({ emailConfirmedAt: new Date(), deactivatedAt: new Date() })
			.where(eq(employees.username, "petro.bondar"))
			.run();

		const response = await list();

		expect(response.body.employees[1]).toMatchObject({
			username: "petro.bondar",
			emailConfirmed: true,
			phoneConfirmed: false,
			active: false,
		});
	});

	test.each([
		["?page=1&limit=2", [1, 2], 1],
		["?page=2&limit=2", [3], 2],
		["?page=3&limit=2", [], 3],
	])("returns the part for %s", async (query, ids, page) => {
		await register(petro);
		await register(maria);

		const response = await list(query);

		expect(response.status).toBe(200);
		expect(
			response.body.employees.map((employee: { id: number }) => employee.id),
		).toEqual(ids);
		expect(response.body).toMatchObject({ page, limit: 2, total: 3 });
	});

	test("accepts the largest limit and page", async () => {
		const response = await list(`?limit=100&page=${Number.MAX_SAFE_INTEGER}`);

		expect(response.status).toBe(200);
		expect(response.body).toMatchObject({ employees: [], total: 1 });
	});

	test.each([
		["page", "0"],
		["page", "1.5"],
		["page", "abc"],
		["page", "1e2"],
		["page", "0x10"],
		["page", ""],
		["limit", "0"],
		["limit", "101"],
		["limit", "abc"],
		["limit", "1e2"],
	])("refuses %s=%j", async (parameter, value) => {
		const response = await list(`?${parameter}=${value}`);

		expect(response.status).toBe(400);
		expect(response.body.error.message).toBe("Invalid request");
		expect(Object.keys(response.body.error.fields)).toEqual([parameter]);
	});

	test.each([
		["manager", 200],
		["worker", 403],
	])("responds to the role %s with %i", async (role, status) => {
		await register({ ...petro, role });

		const response = await list("", await signIn("petro.bondar"));

		expect(response.status).toBe(status);
	});
});
