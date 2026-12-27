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

describe("sign-in limits", () => {
	async function failSignIns(login: string, attempts: number) {
		for (let attempt = 0; attempt < attempts; attempt += 1) {
			expect((await signIn(login, "wrong password")).status).toBe(401);
		}
	}

	test("refuse a login after 10 failed attempts, even with the correct password", async () => {
		setTime("2026-03-01T10:00:00Z");
		await failSignIns("olena-koval", 10);

		const response = await signIn("olena-koval");

		expect(response.status).toBe(429);
		expect(response.body).toEqual({
			error: { message: "Too many failed sign-in attempts, try again later" },
		});
		expect(response.get("Retry-After")).toBe("900");
		expect(response.get("Set-Cookie")).toBeUndefined();
	});

	test("do not lock out a colleague with the same IP address", async () => {
		await failSignIns("petro", 10);

		expect((await signIn("petro")).status).toBe(429);
		expect((await signIn("olena-koval")).status).toBe(200);
	});

	test("refuse every sign-in from an IP address after 100 failed attempts", async () => {
		await Promise.all(
			Array.from({ length: 10 }, (_, index) =>
				failSignIns(`employee-${index}`, 10),
			),
		);

		const response = await signIn("olena-koval");

		expect(response.status).toBe(429);
		expect(response.body).toEqual({
			error: { message: "Too many failed sign-in attempts, try again later" },
		});
	}, 30_000);

	test("do not count refused attempts towards the IP address", async () => {
		await failSignIns("petro", 10);
		for (let attempt = 0; attempt < 100; attempt += 1) {
			expect((await signIn("petro")).status).toBe(429);
		}

		expect((await signIn("olena-koval")).status).toBe(200);
	});

	test("do not count successful sign-ins", async () => {
		await failSignIns("olena-koval", 9);
		for (let attempt = 0; attempt < 11; attempt += 1) {
			expect((await signIn("olena-koval")).status).toBe(200);
		}

		await failSignIns("olena-koval", 1);
		expect((await signIn("olena-koval")).status).toBe(429);
	});

	test.each([
		["olena-koval", "OLENA-Koval"],
		["+380671234567", "+380 (67) 123-45-67"],
	])("count %s and %s as one login", async (login, sameLogin) => {
		await failSignIns(login, 5);
		await failSignIns(sameLogin, 5);

		expect((await signIn(login)).status).toBe(429);
		expect((await signIn(sameLogin)).status).toBe(429);
	});

	test("do not count invalid requests", async () => {
		for (let attempt = 0; attempt < 11; attempt += 1) {
			expect((await signIn("olena-koval", "")).status).toBe(400);
		}

		expect((await signIn("olena-koval")).status).toBe(200);
	});

	test("cannot be avoided with parallel attempts", async () => {
		const responses = await Promise.all(
			Array.from({ length: 20 }, () => signIn("olena-koval", "wrong password")),
		);

		const checked = responses.filter(({ status }) => status === 401);
		expect(checked).toHaveLength(10);
	});

	test("write the reason to the log, without the login", async () => {
		let log = "";
		app = createApp({
			db: connection.db,
			logger: pino({ level: "warn" }, { write: (line) => (log += line) }),
		});
		await failSignIns("olena-koval", 10);
		await signIn("olena-koval");

		expect(log).toContain('"reason":"login limit","msg":"Sign-in refused"');
		expect(log).not.toContain("olena-koval");
	});

	test("end after 15 minutes", async () => {
		setTime("2026-03-01T10:00:00Z");
		await failSignIns("olena-koval", 10);

		setTime("2026-03-01T10:14:59Z");
		expect((await signIn("olena-koval")).status).toBe(429);
		setTime("2026-03-01T10:15:00Z");
		expect((await signIn("olena-koval")).status).toBe(200);
	});

	test("are described in the response headers", async () => {
		const response = await signIn("olena-koval", "wrong password");

		expect(response.get("RateLimit")).toContain("r=99;");
		expect(response.get("RateLimit")).toContain("r=9;");
		expect(response.get("RateLimit-Policy")).toContain("q=100; w=900;");
		expect(response.get("RateLimit-Policy")).toContain("q=10; w=900;");
	});

	describe("with a forwarded address", () => {
		function signInFrom(forwardedFor: string, secret: string) {
			return signIn("olena-koval", secret).set("X-Forwarded-For", forwardedFor);
		}

		async function failSignInsFrom(forwardedFor: string) {
			for (let attempt = 0; attempt < 10; attempt += 1) {
				const response = await signInFrom(forwardedFor, "wrong password");
				expect(response.status).toBe(401);
			}
		}

		test("ignore it by default", async () => {
			await failSignInsFrom("203.0.113.1");

			expect((await signInFrom("203.0.113.2", password)).status).toBe(429);
		});

		test("use the address added by a trusted proxy", async () => {
			app = createApp({
				db: connection.db,
				logger: silentLogger,
				trustProxy: 1,
			});
			await failSignInsFrom("203.0.113.1");

			expect((await signInFrom("203.0.113.2", password)).status).toBe(200);
			// Початок списку надсилає клієнт, проксі додає лише останню адресу
			const forged = await signInFrom("203.0.113.9, 203.0.113.1", password);
			expect(forged.status).toBe(429);
		});

		test("count IPv6 addresses of one /56 network as one", async () => {
			app = createApp({
				db: connection.db,
				logger: silentLogger,
				trustProxy: 1,
			});
			await failSignInsFrom("2001:db8:0:1::1");

			const sameNetwork = await signInFrom("2001:db8:0:2::1", password);
			expect(sameNetwork.status).toBe(429);
			const otherNetwork = await signInFrom("2001:db8:0:100::1", password);
			expect(otherNetwork.status).toBe(200);
		});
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
