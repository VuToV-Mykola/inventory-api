import argon2 from "argon2";
import { eq } from "drizzle-orm";
import { pino } from "pino";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import type { DatabaseConnection } from "../../shared/db/database.js";
import { startContactServices } from "../../shared/testing/contact-services.js";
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
let services: Awaited<ReturnType<typeof startContactServices>>;
let app: ReturnType<typeof createApp>;
let administratorCookie: string;

beforeEach(async () => {
	connection = await createTestDatabase("employees");
	services = await startContactServices(connection.db);
	app = createApp({
		db: connection.db,
		logger: silentLogger,
		...services.senders,
	});
	administratorCookie = await signIn("olena-koval");
});

afterEach(async () => {
	vi.useRealTimers();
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

// Без підтверджених контактів працівник не має доступу до більшості адрес
async function signInConfirmed(login: string) {
	const cookie = await signIn(login);
	await services.confirmContacts(app, cookie);
	return cookie;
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

	test("does not exempt the employee from contact confirmation", async () => {
		const response = await register({
			...petro,
			role: "administrator",
			confirmationExempt: true,
		});

		expect(response.status).toBe(201);
		const list = await request(app)
			.get("/employees")
			.set("Cookie", await signIn("petro.bondar"));
		expect(list.status).toBe(403);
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

	// Друга адреса зайнята: 401 має бути раніше за 409, щоб не видати чужі контакти
	test.each([maria.email, administrator.email])(
		"is refused when the administrator is deactivated during it: %s",
		async (email) => {
			await register({ ...petro, role: "administrator" });
			const otherCookie = await signInConfirmed("petro.bondar");
			const hash = argon2.hash;
			vi.spyOn(argon2, "hash").mockImplementationOnce(async (...args) => {
				const deactivation = await changeAccess(
					"deactivate",
					administrator.id,
					otherCookie,
				);
				expect(deactivation.status).toBe(200);
				return hash(...args);
			});

			const response = await register({ ...maria, email });

			expect(response.status).toBe(401);
			expect(response.body).toEqual({ error: { message: "Unauthorized" } });
			const list = await request(app)
				.get("/employees")
				.set("Cookie", otherCookie);
			expect(list.body.employees.map(({ id }: { id: number }) => id)).toEqual([
				administrator.id,
				2,
			]);
		},
	);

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

			const response = await register(
				maria,
				await signInConfirmed("petro.bondar"),
			);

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

	test("shows confirmed contacts and deactivated employees", async () => {
		await register(petro);
		await services.confirmEmail(app, await signIn("petro.bondar"));
		await changeAccess("deactivate", 2);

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

		const response = await list("", await signInConfirmed("petro.bondar"));

		expect(response.status).toBe(status);
	});
});

function changeAccess(
	action: "deactivate" | "activate",
	id: number | string,
	cookie = administratorCookie,
) {
	return request(app).post(`/employees/${id}/${action}`).set("Cookie", cookie);
}

function currentEmployee(cookie: string) {
	return request(app).get("/auth/me").set("Cookie", cookie);
}

// Між перевіркою сесії та транзакцією може виконатися інший запит.
// Паралельні запити потрапляють у цей момент не завжди, тому відтворюємо його підміною
function deactivateAdministratorBeforeTransaction() {
	const transaction = connection.db.transaction.bind(connection.db);
	vi.spyOn(connection.db, "transaction").mockImplementationOnce((...args) => {
		connection.db
			.update(employees)
			.set({ deactivatedAt: new Date() })
			.where(eq(employees.id, administrator.id))
			.run();
		return transaction(...args);
	});
}

describe("deactivation", () => {
	test("ends all sessions of the employee and only theirs", async () => {
		await register(petro);
		const computer = await signIn("petro.bondar");
		const phone = await signIn("petro.bondar");

		const response = await changeAccess("deactivate", 2);

		expect(response.status).toBe(200);
		expect(response.body).toEqual({ ...registeredPetro, active: false });
		expect((await currentEmployee(computer)).status).toBe(401);
		expect((await currentEmployee(phone)).status).toBe(401);
		expect((await currentEmployee(administratorCookie)).status).toBe(200);
	});

	test("is refused for the administrator's own record", async () => {
		const response = await changeAccess("deactivate", administrator.id);

		expect(response.status).toBe(409);
		expect(response.body).toEqual({
			error: { message: "You cannot deactivate yourself" },
		});
		expect((await currentEmployee(administratorCookie)).status).toBe(200);
	});

	test.each(["99", "0", "abc", "1e0", "9".repeat(20)])(
		"does not find the employee %s",
		async (id) => {
			const response = await changeAccess("deactivate", id);

			expect(response.status).toBe(404);
			expect(response.body).toEqual({
				error: { message: "Employee not found" },
			});
		},
	);

	describe("by two administrators of each other", () => {
		let otherCookie: string;

		beforeEach(async () => {
			await register({ ...petro, role: "administrator" });
			otherCookie = await signInConfirmed("petro.bondar");
		});

		test("leaves one of them active when it is simultaneous", async () => {
			const responses = await Promise.all([
				changeAccess("deactivate", 2),
				changeAccess("deactivate", 1, otherCookie),
			]);

			const statuses = responses.map(({ status }) => status);
			expect(statuses.sort()).toEqual([200, 401]);
			const meResponses = await Promise.all([
				currentEmployee(administratorCookie),
				currentEmployee(otherCookie),
			]);
			expect(meResponses.map(({ status }) => status).sort()).toEqual([
				200, 401,
			]);
		});

		test("is refused when the acting one has just been deactivated", async () => {
			deactivateAdministratorBeforeTransaction();

			const response = await changeAccess("deactivate", 2);

			expect(response.status).toBe(401);
			expect(response.body).toEqual({ error: { message: "Unauthorized" } });
			expect((await currentEmployee(otherCookie)).status).toBe(200);
		});
	});

	test("makes sign-in fail like a wrong password, with the reason only in the log", async () => {
		let log = "";
		app = createApp({
			db: connection.db,
			logger: pino({ level: "warn" }, { write: (line) => (log += line) }),
		});
		await register(petro);
		await changeAccess("deactivate", 2);

		const response = await request(app)
			.post("/auth/login")
			.send({ login: "petro.bondar", password });

		expect(response.status).toBe(401);
		expect(response.body).toEqual({
			error: { message: "Invalid login or password" },
		});
		expect(response.get("Set-Cookie")).toBeUndefined();
		expect(log).toContain('"reason":"employee is deactivated"');
	});

	// Дивимося в базу: часу деактивації в API не видно
	test("keeps the first deactivation time when repeated", async () => {
		await register(petro);
		const deactivatedAt = () =>
			connection.db.select().from(employees).where(eq(employees.id, 2)).get()
				?.deactivatedAt;
		const start = Date.now();
		// Підміняємо лише Date: таймери потрібні справжньому HTTP-з'єднанню
		vi.useFakeTimers({ toFake: ["Date"], now: start });
		await changeAccess("deactivate", 2);
		vi.setSystemTime(start + 60_000);

		const repeated = await changeAccess("deactivate", 2);

		expect(repeated.status).toBe(200);
		expect(repeated.body).toEqual({ ...registeredPetro, active: false });
		expect(deactivatedAt()).toEqual(new Date(start));
	});
});

describe("activation", () => {
	test("allows a new sign-in but does not restore sessions", async () => {
		await register(petro);
		const oldCookie = await signIn("petro.bondar");
		await changeAccess("deactivate", 2);

		const response = await changeAccess("activate", 2);

		expect(response.status).toBe(200);
		expect(response.body).toEqual(registeredPetro);
		expect((await currentEmployee(oldCookie)).status).toBe(401);
		const newCookie = await signIn("petro.bondar");
		expect((await currentEmployee(newCookie)).status).toBe(200);
	});

	test("keeps contacts confirmed", async () => {
		await register(petro);
		await signInConfirmed("petro.bondar");
		await changeAccess("deactivate", 2);

		const response = await changeAccess("activate", 2);

		expect(response.body).toEqual({
			...registeredPetro,
			emailConfirmed: true,
			phoneConfirmed: true,
		});
	});

	test("does not let an administrator undo their own deactivation", async () => {
		await register({ ...petro, role: "administrator" });
		const otherCookie = await signInConfirmed("petro.bondar");
		deactivateAdministratorBeforeTransaction();

		const response = await changeAccess("activate", administrator.id);

		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: { message: "Unauthorized" } });
		const list = await request(app)
			.get("/employees")
			.set("Cookie", otherCookie);
		expect(list.body.employees[0]).toEqual({ ...administrator, active: false });
	});

	test("changes nothing for an active employee", async () => {
		await register(petro);
		const cookie = await signIn("petro.bondar");

		const response = await changeAccess("activate", 2);

		expect(response.status).toBe(200);
		expect(response.body).toEqual(registeredPetro);
		expect((await currentEmployee(cookie)).status).toBe(200);
	});

	test.each(["99", "abc"])("does not find the employee %s", async (id) => {
		const response = await changeAccess("activate", id);

		expect(response.status).toBe(404);
		expect(response.body).toEqual({ error: { message: "Employee not found" } });
	});
});

describe.each(["deactivate", "activate"] as const)(
	"the action %s",
	(action) => {
		test.each(["manager", "worker"])(
			"is refused for the role %s",
			async (role) => {
				await register({ ...petro, role });

				const response = await changeAccess(
					action,
					administrator.id,
					await signInConfirmed("petro.bondar"),
				);

				expect(response.status).toBe(403);
				expect(response.body).toEqual({
					error: { message: "Your role does not allow this action" },
				});
			},
		);
	},
);

function changeContacts(
	id: number | string,
	contacts: object,
	cookie = administratorCookie,
) {
	return request(app)
		.patch(`/employees/${id}/contacts`)
		.set("Cookie", cookie)
		.send(contacts);
}

describe("contact correction", () => {
	const confirmedPetro = {
		...registeredPetro,
		emailConfirmed: true,
		phoneConfirmed: true,
	};

	beforeEach(async () => {
		await register(petro);
		await signInConfirmed("petro.bondar");
	});

	test.each([
		[
			"email",
			{ email: " New@Example.com " },
			{ email: "new@example.com", emailConfirmed: false },
		],
		[
			"phone number",
			{ phone: "+380 (50) 999-88-77" },
			{ phone: "+380509998877", phoneConfirmed: false },
		],
		[
			"email and phone number",
			{ email: "new@example.com", phone: "+380509998877" },
			{
				email: "new@example.com",
				emailConfirmed: false,
				phone: "+380509998877",
				phoneConfirmed: false,
			},
		],
	])(
		"makes only the changed %s unconfirmed",
		async (_name, contacts, changed) => {
			const response = await changeContacts(2, contacts);

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ ...confirmedPetro, ...changed });
			const me = await currentEmployee(await signIn("petro.bondar"));
			expect(me.body).toEqual(response.body);
		},
	);

	// Ті самі правила, що й у реєстрації
	test.each([
		["email", "petro"],
		["email", null],
		["phone", "0501112233"],
		["phone", null],
	])("refuses the invalid %s %j and changes nothing", async (field, value) => {
		const response = await changeContacts(2, {
			email: "new@example.com",
			phone: "+380509998877",
			[field]: value,
		});

		expect(response.status).toBe(400);
		expect(Object.keys(response.body.error.fields)).toEqual([field]);
		await expectPetro(confirmedPetro);
	});

	test.each([{}, { mail: "new@example.com" }])(
		"needs an email or a phone number: %j",
		async (contacts) => {
			const response = await changeContacts(2, contacts);

			expect(response.status).toBe(400);
			expect(response.body).toEqual({
				error: {
					message: "Invalid request",
					fields: {
						email: "Email or phone is required",
						phone: "Email or phone is required",
					},
				},
			});
		},
	);

	test("keeps the confirmation when the values are equal after normalization", async () => {
		const response = await changeContacts(2, {
			email: " PETRO@example.com ",
			phone: "+38 050 111 22 33",
		});

		expect(response.status).toBe(200);
		expect(response.body).toEqual(confirmedPetro);
	});

	test("changes only the value that differs when both are sent", async () => {
		const response = await changeContacts(2, {
			email: "new@example.com",
			phone: petro.phone,
		});

		expect(response.status).toBe(200);
		expect(response.body).toEqual({
			...confirmedPetro,
			email: "new@example.com",
			emailConfirmed: false,
		});
	});

	test.each([
		[["email"], { email: "MARIA@example.com", phone: "+380509998877" }],
		[["phone"], { email: "new@example.com", phone: "+38 050 222 33 44" }],
		[["email", "phone"], { email: maria.email, phone: maria.phone }],
	])(
		"refuses contacts of another employee and names %s",
		async (fields, contacts) => {
			await register(maria);

			const response = await changeContacts(2, contacts);

			expect(response.status).toBe(409);
			expect(response.body).toEqual({
				error: {
					message: "Contact already taken",
					fields: Object.fromEntries(
						fields.map((field) => [field, "Already taken"]),
					),
				},
			});
			await expectPetro(confirmedPetro);
		},
	);

	test.each(["99", "abc"])("does not find the employee %s", async (id) => {
		const response = await changeContacts(id, { email: "new@example.com" });

		expect(response.status).toBe(404);
		expect(response.body).toEqual({ error: { message: "Employee not found" } });
	});

	test("keeps the sessions and replaces the login", async () => {
		const cookie = await signIn("petro@example.com");

		await changeContacts(2, {
			email: "new@example.com",
			phone: "+380509998877",
		});

		expect((await currentEmployee(cookie)).status).toBe(200);
		await signIn("new@example.com");
		await signIn("+380509998877");
		for (const login of [petro.email, petro.phone]) {
			const response = await request(app)
				.post("/auth/login")
				.send({ login, password });
			expect(response.status).toBe(401);
		}
	});

	test("is allowed for a deactivated employee and does not return access", async () => {
		await changeAccess("deactivate", 2);

		const response = await changeContacts(2, { email: "new@example.com" });

		expect(response.status).toBe(200);
		expect(response.body).toEqual({
			...confirmedPetro,
			email: "new@example.com",
			emailConfirmed: false,
			active: false,
		});
	});

	// Друга адреса зайнята: 401 має бути раніше за 409, щоб не видати чужі контакти
	test.each(["new@example.com", administrator.email])(
		"is refused when the administrator has just been deactivated: %s",
		async (email) => {
			const petroCookie = await signIn("petro.bondar");
			deactivateAdministratorBeforeTransaction();

			const response = await changeContacts(2, { email });

			expect(response.status).toBe(401);
			expect(response.body).toEqual({ error: { message: "Unauthorized" } });
			expect((await currentEmployee(petroCookie)).body).toEqual(confirmedPetro);
		},
	);

	test.each(["manager", "worker"])(
		"is refused for the role %s",
		async (role) => {
			await register({ ...maria, role });

			const response = await changeContacts(
				2,
				{ email: "new@example.com" },
				await signInConfirmed("maria"),
			);

			expect(response.status).toBe(403);
			expect(response.body).toEqual({
				error: { message: "Your role does not allow this action" },
			});
			await expectPetro(confirmedPetro);
		},
	);

	async function expectPetro(expected: object) {
		const me = await currentEmployee(await signIn("petro.bondar"));
		expect(me.body).toEqual(expected);
	}
});
