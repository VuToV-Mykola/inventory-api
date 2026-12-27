import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import type { DatabaseConnection } from "../../shared/db/database.js";
import { startContactServices } from "../../shared/testing/contact-services.js";
import { resetToken } from "../../shared/testing/mail-server.js";
import {
	administrator,
	createTestDatabase,
	newEmployeeState,
	password,
	sessionCookie,
	silentLogger,
} from "../../shared/testing/test-app.js";

let connection: DatabaseConnection;
let services: Awaited<ReturnType<typeof startContactServices>>;
let app: ReturnType<typeof createApp>;
let administratorCookie: string;
let petroCookie: string;

const petro = {
	id: 2,
	firstName: "Petro",
	lastName: "Bondar",
	username: "petro",
	email: "petro@example.com",
	phone: "+380501112233",
	role: "worker",
	...newEmployeeState,
	emailConfirmed: true,
	phoneConfirmed: true,
};

const maria = {
	firstName: "Maria",
	lastName: "Shevchenko",
	username: "maria",
	email: "maria@example.com",
	phone: "+380502223344",
	role: "manager",
};

// Петро має підтверджені контакти, щоб було видно, що саме їх скидає
beforeEach(async () => {
	connection = await createTestDatabase("employee-correction");
	services = await startContactServices(connection.db);
	app = createApp({
		db: connection.db,
		logger: silentLogger,
		passwordResetUrl: "https://inventory.example.com/reset",
		...services.senders,
	});
	administratorCookie = await signIn("olena-koval");
	const { firstName, lastName, username, email, phone, role } = petro;
	await register({ firstName, lastName, username, email, phone, role });
	petroCookie = await signIn("petro");
	await services.confirmContacts(app, petroCookie);
	services.emails.length = 0;
});

afterEach(async () => {
	await services.close();
	connection.close();
});

function login(name: string) {
	return request(app).post("/auth/login").send({ login: name, password });
}

async function signIn(name: string) {
	const response = await login(name);
	expect(response.status).toBe(200);
	return sessionCookie(response);
}

async function register(employee: object) {
	const response = await request(app)
		.post("/employees")
		.set("Cookie", administratorCookie)
		.send({ ...employee, password });
	expect(response.status).toBe(201);
}

function correct(
	id: number | string,
	changes: object,
	cookie = administratorCookie,
) {
	return request(app)
		.patch(`/employees/${id}`)
		.set("Cookie", cookie)
		.send(changes);
}

async function listed(id: number) {
	const response = await request(app)
		.get("/employees")
		.set("Cookie", administratorCookie);
	expect(response.status).toBe(200);
	return response.body.employees.find(
		(employee: { id: number }) => employee.id === id,
	);
}

test.each([
	[{ firstName: " Pavlo " }, { firstName: "Pavlo" }],
	[{ lastName: "Bondarenko" }, { lastName: "Bondarenko" }],
	[{ username: " Pavlo.B " }, { username: "pavlo.b" }],
	[
		{ email: " New@Example.com " },
		{ email: "new@example.com", emailConfirmed: false },
	],
	[
		{ phone: "+380 (50) 999-88-77" },
		{ phone: "+380509998877", phoneConfirmed: false },
	],
	[{ role: "administrator" }, { role: "administrator" }],
	[{ role: "manager" }, { role: "manager" }],
	[
		{
			firstName: "Pavlo",
			lastName: "Bondarenko",
			username: "pavlo",
			email: "new@example.com",
			phone: "+380509998877",
			role: "manager",
		},
		{
			firstName: "Pavlo",
			lastName: "Bondarenko",
			username: "pavlo",
			email: "new@example.com",
			emailConfirmed: false,
			phone: "+380509998877",
			phoneConfirmed: false,
			role: "manager",
		},
	],
])("changes only what is sent: %j", async (changes, expected) => {
	const response = await correct(2, changes);

	expect(response.status).toBe(200);
	expect(response.body).toEqual({ ...petro, ...expected });
	expect(await listed(2)).toEqual({ ...petro, ...expected });
	expect(await listed(1)).toEqual(administrator);
});

const correctable = [
	"firstName",
	"lastName",
	"username",
	"email",
	"phone",
	"role",
];

// Кожне тіло у власному масиві, бо сам масив [] test.each розгорнув би в аргументи
test.each([[{}], [{ password, active: false }], [[]], [["firstName"]]])(
	"needs at least one of the fields: %j",
	async (changes) => {
		const response = await correct(2, changes);

		expect(response.status).toBe(400);
		expect(response.body).toEqual({
			error: {
				message: "Invalid request",
				fields: Object.fromEntries(
					correctable.map((field) => [field, "At least one field is required"]),
				),
			},
		});
	},
);

test("ignores other fields", async () => {
	const response = await correct(2, {
		firstName: "Pavlo",
		id: 7,
		password: "another secret passphrase",
		active: false,
		emailConfirmed: false,
	});

	expect(response.status).toBe(200);
	expect(response.body).toEqual({ ...petro, firstName: "Pavlo" });
	// Пароль лишився попереднім
	await signIn("petro");
});

test("names every invalid field and changes nothing", async () => {
	const all = await correct(2, {
		firstName: " ",
		lastName: "a".repeat(101),
		username: "1petro",
		email: "petro",
		phone: "0501112233",
		role: "owner",
	});
	const one = await correct(2, { firstName: "Pavlo", username: null });

	expect(all.status).toBe(400);
	expect(Object.keys(all.body.error.fields)).toEqual(correctable);
	expect(one.status).toBe(400);
	expect(one.body.error.fields).toEqual({ username: "Required" });
	expect(await listed(2)).toEqual(petro);
});

test("changes nothing when the values are equal after normalization", async () => {
	const response = await correct(2, {
		firstName: " Petro ",
		lastName: "Bondar",
		username: "PETRO",
		email: " PETRO@example.com ",
		phone: "+38 050 111 22 33",
		role: "worker",
	});

	expect(response.status).toBe(200);
	expect(response.body).toEqual(petro);
});

test.each([
	[["username"], { username: "MARIA", email: "new@example.com" }],
	[["email"], { email: "MARIA@example.com", username: "pavlo" }],
	[["phone"], { phone: "+38 050 222 33 44", firstName: "Pavlo" }],
	[
		["username", "email", "phone"],
		{ username: maria.username, email: maria.email, phone: maria.phone },
	],
])("names the taken fields %j and changes nothing", async (fields, changes) => {
	await register(maria);

	const response = await correct(2, changes);

	expect(response.status).toBe(409);
	expect(response.body).toEqual({
		error: {
			message: "Employee cannot be changed",
			fields: Object.fromEntries(
				fields.map((field) => [field, "Already taken"]),
			),
		},
	});
	expect(await listed(2)).toEqual(petro);
});

test.each(["99", "0", "abc", "1e0"])(
	"does not find the employee %s",
	async (id) => {
		const response = await correct(id, { firstName: "Pavlo" });

		expect(response.status).toBe(404);
		expect(response.body).toEqual({ error: { message: "Employee not found" } });
	},
);

test.each(["manager", "worker"])("is refused for the role %s", async (role) => {
	await register({ ...maria, role });

	const response = await correct(
		2,
		{ firstName: "Pavlo" },
		await signIn("maria"),
	);

	expect(response.status).toBe(403);
	expect(response.body).toEqual({
		error: { message: "Your role does not allow this action" },
	});
	expect(await listed(2)).toEqual(petro);
});

test("replaces the username at once and keeps the sessions", async () => {
	const response = await correct(2, { username: "pavlo" });
	expect(response.status).toBe(200);

	const me = await request(app).get("/auth/me").set("Cookie", petroCookie);
	expect(me.status).toBe(200);
	expect(me.body.username).toBe("pavlo");
	expect((await login("petro")).status).toBe(401);
	await signIn("pavlo");

	await register(maria);
	expect((await correct(3, { username: "petro" })).status).toBe(200);
	const newPetro = await request(app)
		.get("/auth/me")
		.set("Cookie", await signIn("petro"));
	expect(newPetro.body.id).toBe(3);
});

// Код можна запросити лише для непідтвердженого контакту, а посилання лише для
// підтвердженого, тому код належить Марії, а посилання Петрові
async function requestMariaCode(contact: "email" | "phone") {
	await register(maria);
	const cookie = await signIn("maria");
	const code = await services.requestCode[contact](app, cookie);
	return () =>
		request(app)
			.post(`/auth/contacts/${contact}/confirm`)
			.set("Cookie", cookie)
			.send({ code });
}

async function requestPetroReset() {
	const requested = await request(app)
		.post("/auth/password-reset/request")
		.send({ email: petro.email });
	expect(requested.status).toBe(202);
	// Відповідь не чекає на лист, тому на нього чекає тест
	await vi.waitFor(() => expect(services.emails).toHaveLength(1), 5000);
	const token = resetToken(services.emails[0]);
	return () =>
		request(app)
			.post("/auth/password-reset/confirm")
			.send({ token, newPassword: "a brand new passphrase" });
}

test.each([
	["email", "new@example.com"],
	["phone", "+380509998877"],
] as const)(
	"a changed %s deletes its code, even when the old one returns",
	async (contact, value) => {
		const confirm = await requestMariaCode(contact);

		await correct(3, { [contact]: value });
		await correct(3, { [contact]: maria[contact] });

		expect((await confirm()).status).toBe(400);
	},
);

test("a changed email deletes the reset link, even when the old one returns", async () => {
	const reset = await requestPetroReset();

	await correct(2, { email: "new@example.com" });
	await correct(2, { email: petro.email });

	expect((await reset()).status).toBe(400);
});

test("other changes and an equal email keep the code", async () => {
	const confirm = await requestMariaCode("email");

	const response = await correct(3, {
		firstName: "Marta",
		username: "marta",
		email: "MARIA@example.com",
		phone: "+380509998877",
		role: "worker",
	});

	expect(response.status).toBe(200);
	expect((await confirm()).status).toBe(200);
});

test("other changes and an equal email keep the reset link", async () => {
	const reset = await requestPetroReset();

	const response = await correct(2, {
		firstName: "Pavlo",
		username: "pavlo",
		email: "PETRO@example.com",
		phone: "+380509998877",
		role: "manager",
	});

	expect(response.status).toBe(200);
	expect((await reset()).status).toBe(204);
});

test("corrects a deactivated employee and does not return access", async () => {
	const deactivation = await request(app)
		.post("/employees/2/deactivate")
		.set("Cookie", administratorCookie);
	expect(deactivation.status).toBe(200);

	const response = await correct(2, {
		lastName: "Koval",
		username: "pavlo",
		role: "manager",
	});

	expect(response.status).toBe(200);
	expect(response.body).toEqual({
		...petro,
		lastName: "Koval",
		username: "pavlo",
		role: "manager",
		active: false,
	});
	expect((await login("pavlo")).status).toBe(401);
});

test("administrators correct their own data and keep their access", async () => {
	const changes = {
		firstName: "Olha",
		lastName: "Koval-Bondar",
		username: "olha",
		email: "olha@example.com",
		phone: "+380509998877",
	};

	// Власна незмінена роль не заважає зберегти повну форму
	const response = await correct(administrator.id, {
		...changes,
		role: "administrator",
	});

	expect(response.status).toBe(200);
	expect(response.body).toEqual({ ...administrator, ...changes });
	expect(await listed(administrator.id)).toEqual(response.body);
});

test.each([
	["alone", { role: "manager" }, {}],
	["with allowed changes", { role: "worker", firstName: "Olha" }, {}],
	[
		"with taken fields",
		{
			role: "manager",
			username: maria.username,
			email: maria.email,
			phone: maria.phone,
		},
		{
			username: "Already taken",
			email: "Already taken",
			phone: "Already taken",
		},
	],
])(
	"administrators cannot change their own role: %s",
	async (_name, changes, takenFields) => {
		await register(maria);

		const response = await correct(administrator.id, changes);

		expect(response.status).toBe(409);
		expect(response.body).toEqual({
			error: {
				message: "Employee cannot be changed",
				fields: { ...takenFields, role: "You cannot change your own role" },
			},
		});
		expect(await listed(administrator.id)).toEqual(administrator);
	},
);

test.each(["manager", "worker"])(
	"the role %s cannot change a role, also its own",
	async (role) => {
		await register({ ...maria, role });
		const cookie = await signIn("maria");

		for (const id of [2, 3]) {
			const response = await correct(id, { role: "administrator" }, cookie);

			expect(response.status).toBe(403);
			expect(response.body).toEqual({
				error: { message: "Your role does not allow this action" },
			});
		}
		expect(await listed(2)).toEqual(petro);
		expect((await listed(3)).role).toBe(role);
	},
);

test("a new role takes effect in the current session", async () => {
	const listEmployees = () =>
		request(app).get("/employees").set("Cookie", petroCookie);
	const correctMaria = () => correct(3, { firstName: "Marta" }, petroCookie);
	await register(maria);
	expect((await listEmployees()).status).toBe(403);

	expect((await correct(2, { role: "administrator" })).status).toBe(200);
	expect((await listEmployees()).status).toBe(200);
	expect((await correctMaria()).status).toBe(200);

	expect((await correct(2, { role: "manager" })).status).toBe(200);
	expect((await listEmployees()).status).toBe(200);
	expect((await correctMaria()).status).toBe(403);

	expect((await correct(2, { role: "worker" })).status).toBe(200);
	expect((await listEmployees()).status).toBe(403);
	const me = await request(app).get("/auth/me").set("Cookie", petroCookie);
	expect(me.status).toBe(200);
	expect(me.body).toEqual(petro);
});

test("the correction of contacts still ignores the role", async () => {
	const response = await request(app)
		.patch("/employees/2/contacts")
		.set("Cookie", administratorCookie)
		.send({ email: petro.email, role: "manager" });

	expect(response.status).toBe(200);
	expect(response.body).toEqual(petro);
});
