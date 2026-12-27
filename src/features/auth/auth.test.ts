import argon2 from "argon2";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { pino } from "pino";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import {
	type DatabaseConnection,
	openDatabase,
} from "../../shared/db/database.js";
import { createFirstAdministrator } from "../employees/employees.js";
import { type Employee, employees } from "../employees/schema.js";

const silentLogger = pino({ level: "silent" });
const password = "correct horse battery";

let databaseNumber = 0;
let connection: DatabaseConnection;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
	// Окремий файл на кожен тест: базу невдалого тесту можна дослідити
	databaseNumber += 1;
	connection = openDatabase(`data/test/auth-${databaseNumber}.db`);
	migrate(connection.db, { migrationsFolder: "drizzle" });
	await createFirstAdministrator(connection.db, {
		firstName: "Olena",
		lastName: "Koval",
		username: "Olena-Koval",
		email: "Olena@Example.com",
		phone: "+380 (67) 123-45-67",
		password,
	});
	app = createApp({ db: connection.db, logger: silentLogger });
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	connection.close();
});

function signIn(login: string, secret = password) {
	return request(app).post("/auth/login").send({ login, password: secret });
}

// Береться вручну: supertest не надсилає Secure cookie через звичайний HTTP
function sessionCookie(response: request.Response) {
	const header = response.get("Set-Cookie")?.[0] ?? "";
	return header.split(";")[0] ?? "";
}

function get(path: string, cookie: string) {
	return request(app).get(path).set("Cookie", cookie);
}

// Підміняємо лише Date: таймери потрібні справжньому HTTP-з'єднанню
function setTime(time: string) {
	vi.useFakeTimers({ toFake: ["Date"], now: new Date(time) });
}

const administrator = {
	id: 1,
	firstName: "Olena",
	lastName: "Koval",
	username: "olena-koval",
	email: "olena@example.com",
	phone: "+380671234567",
	role: "administrator",
	emailConfirmed: false,
	phoneConfirmed: false,
};

describe("sign-in", () => {
	test("returns the current employee", async () => {
		const response = await signIn("olena-koval");

		expect(response.status).toBe(200);
		expect(response.body).toEqual(administrator);
	});

	test.each([
		"olena-koval",
		"OLENA-Koval",
		"olena@example.com",
		"Olena@EXAMPLE.com",
		"+380671234567",
		"+380 (67) 123-45-67",
	])("accepts the login %s", async (login) => {
		const response = await signIn(login);

		expect(response.status).toBe(200);
		expect(response.body.id).toBe(administrator.id);
	});

	test("refuses an unknown login and a wrong password in the same way", async () => {
		const verify = vi.spyOn(argon2, "verify");

		const unknownLogin = await signIn("nobody");
		expect(verify).toHaveBeenCalledTimes(1);
		const wrongPassword = await signIn("olena-koval", "wrong password");
		expect(verify).toHaveBeenCalledTimes(2);

		for (const response of [unknownLogin, wrongPassword]) {
			expect(response.status).toBe(401);
			expect(response.body).toEqual({
				error: { message: "Invalid login or password" },
			});
			expect(response.get("Set-Cookie")).toBeUndefined();
		}
	});

	test("names the missing fields", async () => {
		const response = await request(app).post("/auth/login");

		expect(response.status).toBe(400);
		expect(response.body).toEqual({
			error: {
				message: "Invalid request",
				fields: { login: "Required", password: "Required" },
			},
		});
	});

	test("refuses a body that is not an object", async () => {
		const response = await request(app).post("/auth/login").send([]);

		expect(response.status).toBe(400);
		expect(response.body).toEqual({
			error: { message: "Invalid request", fields: {} },
		});
	});

	// Рядок змінюємо напряму: адрес API для цих дій ще немає
	test.each<[string, Partial<Employee>]>([
		["is deactivated", { deactivatedAt: new Date() }],
		["gets a new password", { passwordHash: "changed" }],
	])("fails when the employee %s during it", async (_name, change) => {
		const verify = argon2.verify;
		vi.spyOn(argon2, "verify").mockImplementationOnce(async (...args) => {
			const matches = await verify(...args);
			connection.db.update(employees).set(change).run();
			return matches;
		});

		const response = await signIn("olena-koval");

		expect(response.status).toBe(401);
		expect(response.body).toEqual({
			error: { message: "Invalid login or password" },
		});
		expect(response.get("Set-Cookie")).toBeUndefined();
	});
});

describe("session cookie", () => {
	test("is protected and expires with the session", async () => {
		setTime("2026-03-01T10:00:00Z");

		const [cookie] = (await signIn("olena-koval")).get("Set-Cookie") ?? [];

		expect(cookie?.split("; ").slice(1).sort()).toEqual([
			"Expires=Sun, 08 Mar 2026 10:00:00 GMT",
			"HttpOnly",
			"Path=/",
			"SameSite=Lax",
			"Secure",
		]);
	});

	test("is sent over plain HTTP when configuration allows it", async () => {
		app = createApp({
			db: connection.db,
			logger: silentLogger,
			cookieSecure: false,
		});

		const [cookie] = (await signIn("olena-koval")).get("Set-Cookie") ?? [];

		expect(cookie).toContain("HttpOnly");
		expect(cookie).not.toContain("Secure");
	});
});

describe("session", () => {
	test("identifies the employee", async () => {
		const cookie = sessionCookie(await signIn("olena-koval"));

		const response = await get("/auth/me", cookie);

		expect(response.status).toBe(200);
		expect(response.body).toEqual(administrator);
	});

	test("opens unknown addresses as 404", async () => {
		const cookie = sessionCookie(await signIn("olena-koval"));

		const response = await get("/unknown", cookie);

		expect(response.status).toBe(404);
		expect(response.body).toEqual({ error: { message: "Not found" } });
	});

	test("sign-out ends only the current session", async () => {
		const first = sessionCookie(await signIn("olena-koval"));
		const second = sessionCookie(await signIn("olena-koval"));

		const signedOut = await request(app)
			.post("/auth/logout")
			.set("Cookie", first);

		expect(signedOut.status).toBe(204);
		expect(signedOut.get("Set-Cookie")?.[0]).toMatch(
			/^session=;.*Expires=Thu, 01 Jan 1970/,
		);
		expect((await get("/auth/me", first)).status).toBe(401);
		expect((await get("/auth/me", second)).status).toBe(200);
	});

	test("stops working after seven days", async () => {
		setTime("2026-03-01T10:00:00Z");
		const cookie = sessionCookie(await signIn("olena-koval"));

		setTime("2026-03-08T09:59:59Z");
		expect((await get("/auth/me", cookie)).status).toBe(200);
		setTime("2026-03-08T10:00:00Z");
		expect((await get("/auth/me", cookie)).status).toBe(401);
	});

	test("is deleted by a later sign-in once it has expired", async () => {
		setTime("2026-03-01T10:00:00Z");
		const expired = sessionCookie(await signIn("olena-koval"));
		setTime("2026-03-09T10:00:00Z");
		await signIn("olena-koval");

		// Годинник назад: якби запис лишився в базі, сесія знову працювала б
		setTime("2026-03-01T10:00:00Z");
		expect((await get("/auth/me", expired)).status).toBe(401);
	});

	test.each(["session=made-up", "session=j%3A%7B%22a%22%3A1%7D"])(
		"is refused for the cookie %s",
		async (cookie) => {
			expect((await get("/auth/me", cookie)).status).toBe(401);
		},
	);
});

test("the log contains neither the session token nor the password", async () => {
	let log = "";
	app = createApp({
		db: connection.db,
		logger: pino({ level: "trace" }, { write: (line) => (log += line) }),
	});

	const cookie = sessionCookie(await signIn("olena-koval"));
	await signIn("nobody");
	await get("/auth/me", cookie);
	const malformed = await request(app)
		.post("/auth/login")
		.type("json")
		.send(`{"password":"${password}"`);
	await request(app).post("/auth/logout").set("Cookie", cookie);

	expect(malformed.status).toBe(400);
	expect(malformed.body).toEqual({ error: { message: "Bad Request" } });
	const token = cookie.replace("session=", "");
	expect(token).toHaveLength(43);
	expect(log).toContain("/auth/logout");
	expect(log).not.toContain(token);
	expect(log).not.toContain(password);
});
