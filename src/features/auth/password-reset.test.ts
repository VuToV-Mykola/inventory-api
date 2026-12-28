import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import argon2 from "argon2";
import { pino } from "pino";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import { startStockApp } from "../../shared/testing/stock-app.js";
import {
	administrator,
	password,
	sessionCookie,
	silentLogger,
} from "../../shared/testing/test-app.js";

const newPassword = "a brand new passphrase";
const confirmPath = "/auth/password-reset/confirm";
// Правильний формат, але такого коду ніхто не видавав
const unknownCode = "0000-0000-0000-0000";
const petroId = 2;

let shop: Awaited<ReturnType<typeof startStockApp>>;
let app: ReturnType<typeof createApp>;
let administratorCookie: string;
let petroCookie: string;

beforeEach(async () => {
	shop = await startStockApp("password-reset");
	app = shop.app;
	administratorCookie = shop.administratorCookie;
	petroCookie = await shop.register("petro", "worker");
});

afterEach(() => shop.close());

function signIn(login: string, secret = password) {
	return request(app).post("/auth/login").send({ login, password: secret });
}

function requestCode(
	id: number | string = petroId,
	cookie = administratorCookie,
) {
	return request(app)
		.post(`/employees/${id}/password-reset`)
		.set("Cookie", cookie);
}

async function issueCode(id = petroId, cookie = administratorCookie) {
	const response = await requestCode(id, cookie);
	expect(response.status).toBe(201);
	return response.body.code as string;
}

function confirmReset(code: string, secret: unknown = newPassword) {
	return request(app)
		.post(confirmPath)
		.set("Authorization", `Bearer ${code}`)
		.send({ newPassword: secret });
}

async function expectRefusal(response: ReturnType<typeof confirmReset>) {
	const { status, body, headers } = await response;
	expect(status).toBe(401);
	expect(body).toEqual({ error: { message: "Invalid or expired code" } });
	expect(headers["www-authenticate"]).toBe("Bearer");
}

async function sessionStatus(cookie: string) {
	const response = await request(app).get("/auth/me").set("Cookie", cookie);
	return response.status;
}

// Підміняємо лише Date: таймери потрібні справжньому HTTP-з'єднанню
function setTime(time: string) {
	vi.useFakeTimers({ toFake: ["Date"], now: new Date(time) });
}

async function changeAccess(id: number, action: "deactivate" | "activate") {
	const response = await request(app)
		.post(`/employees/${id}/${action}`)
		.set("Cookie", administratorCookie);
	expect(response.status).toBe(200);
}

async function correct(id: number, change: object) {
	const response = await request(app)
		.patch(`/employees/${id}`)
		.set("Cookie", administratorCookie)
		.send(change);
	expect(response.status).toBe(200);
}

// Зміна відбувається, коли код уже перевірено, а новий пароль ще хешується
function changeWhileHashing(change: () => unknown) {
	const hash = argon2.hash;
	vi.spyOn(argon2, "hash").mockImplementationOnce(async (...args) => {
		await change();
		return hash(...args);
	});
}

test("an employee without confirmed contacts sets a new password with a code from an administrator", async () => {
	setTime("2026-03-01T10:00:00Z");
	administratorCookie = await shop.signIn("olena-koval");
	petroCookie = await shop.signIn("petro");
	const me = await request(app).get("/auth/me").set("Cookie", petroCookie);
	expect(me.body).toMatchObject({
		emailConfirmed: false,
		phoneConfirmed: false,
	});
	const sugar = { name: "Цукор", unit: "piece" };
	await shop.post("/products", administratorCookie, sugar);
	await shop.post("/products/1/receipts", petroCookie, { quantity: 1 });

	const issued = await requestCode();
	expect(issued.status).toBe(201);
	expect(issued.get("Cache-Control")).toBe("no-store");
	expect(issued.body).toEqual({
		code: expect.stringMatching(
			/^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/,
		),
		expiresAt: "2026-03-01T10:15:00.000Z",
	});
	const { code } = issued.body;

	const confirmed = await confirmReset(code);
	expect(confirmed.status).toBe(204);
	expect(confirmed.get("Set-Cookie")).toBeUndefined();

	expect(await sessionStatus(petroCookie)).toBe(401);
	expect((await signIn("petro")).status).toBe(401);
	const signedIn = await signIn("petro", newPassword);
	expect(signedIn.status).toBe(200);
	expect(await sessionStatus(sessionCookie(signedIn))).toBe(200);
	await expectRefusal(confirmReset(code));
	// Інших працівників скидання не торкається
	expect(await sessionStatus(administratorCookie)).toBe(200);
	expect((await signIn(administrator.username)).status).toBe(200);
});

describe("issuing a code", () => {
	test.each(["manager", "worker"])("is refused for a %s", async (role) => {
		const cookie = await shop.register("maria", role);

		const response = await requestCode(petroId, cookie);

		expect(response.status).toBe(403);
		expect(response.body).toEqual({
			error: { message: "Your role does not allow this action" },
		});
	});

	test("needs a session", async () => {
		expect((await requestCode(petroId, "")).status).toBe(401);
	});

	test.each(["99", "abc", "0", "1.5"])(
		"responds 404 for the id %s",
		async (id) => {
			const response = await requestCode(id);

			expect(response.status).toBe(404);
			expect(response.body).toEqual({
				error: { message: "Employee not found" },
			});
		},
	);

	test("responds 409 for the administrator's own record", async () => {
		const response = await requestCode(administrator.id);

		expect(response.status).toBe(409);
		expect(response.body).toEqual({
			error: { message: "You cannot issue a reset code to yourself" },
		});
	});

	test("responds 409 for a deactivated employee", async () => {
		await changeAccess(petroId, "deactivate");

		const response = await requestCode();

		expect(response.status).toBe(409);
		expect(response.body).toEqual({
			error: { message: "Employee is deactivated" },
		});
	});

	test.each(["administrator", "manager"])("works for a %s", async (role) => {
		await shop.register("maria", role);

		expect((await confirmReset(await issueCode(3))).status).toBe(204);
		expect((await signIn("maria", newPassword)).status).toBe(200);
	});

	test("replaces the earlier code, also from another administrator", async () => {
		const mariaCookie = await shop.register("maria", "administrator");
		const first = await issueCode();
		const second = await issueCode();
		const third = await issueCode(petroId, mariaCookie);

		await expectRefusal(confirmReset(first));
		await expectRefusal(confirmReset(second));
		expect((await confirmReset(third)).status).toBe(204);
	});
});

describe("a code", () => {
	test.each<[string, (code: string) => string]>([
		["in lower case", (code) => code.toLowerCase()],
		["without hyphens", (code) => code.replaceAll("-", "")],
	])("works %s", async (_name, write) => {
		const code = await issueCode();

		expect((await confirmReset(write(code))).status).toBe(204);
	});

	test("expires after 15 minutes", async () => {
		setTime("2026-03-01T10:00:00Z");
		administratorCookie = await shop.signIn("olena-koval");
		const code = await issueCode();

		setTime("2026-03-01T10:15:00Z");
		await expectRefusal(confirmReset(code));
		setTime("2026-03-01T10:14:59Z");
		expect((await confirmReset(code)).status).toBe(204);
	});

	test("works once for parallel requests", async () => {
		const code = await issueCode();

		const responses = await Promise.all([
			confirmReset(code),
			confirmReset(code, "another new passphrase"),
		]);

		expect(responses.map(({ status }) => status).sort()).toEqual([204, 401]);
	});

	test.each([
		unknownCode,
		"made-up",
		"",
		"UUUU-UUUU-UUUU-UUUU",
		`${unknownCode} ${unknownCode}`,
	])("is refused when it is %j, without hashing the password", async (code) => {
		await issueCode();
		const hash = vi.spyOn(argon2, "hash");

		await expectRefusal(confirmReset(code));

		expect(hash).not.toHaveBeenCalled();
	});

	test("is accepted only in the authorization header", async () => {
		const code = await issueCode();
		const post = (path = confirmPath) =>
			request(app).post(path).send({ newPassword });

		await expectRefusal(post());
		await expectRefusal(post(`${confirmPath}?code=${code}&token=${code}`));
		await expectRefusal(
			request(app).post(confirmPath).send({ token: code, code, newPassword }),
		);
		await expectRefusal(post().set("Cookie", `session=${code}`));
		await expectRefusal(post().set("Cookie", petroCookie));
		await expectRefusal(post().set("Authorization", code));
		await expectRefusal(post().set("Authorization", `Basic ${code}`));

		expect((await confirmReset(code)).status).toBe(204);
	});

	test("opens no other endpoint", async () => {
		const code = await issueCode();

		for (const path of ["/auth/me", "/employees", "/products"]) {
			const response = await request(app)
				.get(path)
				.set("Authorization", `Bearer ${code}`)
				.set("Cookie", `session=${code}`);
			expect(response.status).toBe(401);
		}
	});
});

describe("the body", () => {
	function sendRaw(code: string, body: string) {
		return request(app)
			.post(confirmPath)
			.set("Authorization", `Bearer ${code}`)
			.set("Content-Type", "application/json")
			.send(body);
	}
	const oversized = JSON.stringify({ newPassword: "a".repeat(200_000) });

	test.each([
		["malformed", '{"newPassword"'],
		["oversized", oversized],
		["invalid", "{}"],
	])("that is %s responds 401 with a bad code", async (_name, body) => {
		await expectRefusal(sendRaw(unknownCode, body));
	});

	test("that is wrong does not use up a good code", async () => {
		const code = await issueCode();

		expect((await sendRaw(code, '{"newPassword"')).status).toBe(400);
		expect((await sendRaw(code, oversized)).status).toBe(413);
		for (const [secret, message] of [
			[undefined, "Required"],
			[123_456_789_012, "Required"],
			["a".repeat(11), "Must have at least 12 characters"],
			["a".repeat(129), "Must have at most 128 characters"],
		]) {
			const response = await sendRaw(
				code,
				JSON.stringify({ newPassword: secret }),
			);
			expect(response.status).toBe(400);
			expect(response.body).toEqual({
				error: { message: "Invalid request", fields: { newPassword: message } },
			});
		}

		expect((await confirmReset(code)).status).toBe(204);
	});

	test("may repeat the forgotten password", async () => {
		expect((await confirmReset(await issueCode(), password)).status).toBe(204);
		expect((await signIn("petro")).status).toBe(200);
	});

	test.each(["{}", '{"newPassword"'])(
		"%s responds 401 when the code is withdrawn while the body arrives",
		async (body) => {
			const code = await issueCode();
			const server = createServer(app);
			await new Promise<void>((resolve) => server.listen(0, resolve));
			const { port } = server.address() as AddressInfo;

			const status = await new Promise((resolve, reject) => {
				const sent = httpRequest(
					{
						port,
						method: "POST",
						path: confirmPath,
						headers: {
							Authorization: `Bearer ${code}`,
							"Content-Type": "application/json",
							"Content-Length": Buffer.byteLength(body),
						},
					},
					(response) => {
						response.resume();
						resolve(response.statusCode);
					},
				);
				sent.on("error", reject);
				// Застосунок отримує запит першим і до цього обробника вже чекає на тіло
				server.once("request", async () => {
					await issueCode().catch(reject);
					sent.end(body.slice(1));
				});
				sent.write(body.slice(0, 1));
			});
			await new Promise((resolve) => server.close(resolve));

			expect(status).toBe(401);
		},
	);
});

describe("a code stops working", () => {
	test("after a password change", async () => {
		const code = await issueCode();
		const change = await request(app)
			.post("/auth/password")
			.set("Cookie", petroCookie)
			.send({ currentPassword: password, newPassword: "another passphrase" });
		expect(change.status).toBe(204);

		await expectRefusal(confirmReset(code));
	});

	test("after a deactivation, even when access returns", async () => {
		const code = await issueCode();
		await changeAccess(petroId, "deactivate");
		await expectRefusal(confirmReset(code));
		await changeAccess(petroId, "activate");

		await expectRefusal(confirmReset(code));
		expect((await signIn("petro")).status).toBe(200);
	});

	test("after the deactivation of its issuer, even when access returns", async () => {
		const mariaCookie = await shop.register("maria", "administrator");
		const code = await issueCode(petroId, mariaCookie);
		await changeAccess(3, "deactivate");
		await expectRefusal(confirmReset(code));
		await changeAccess(3, "activate");

		await expectRefusal(confirmReset(code));
	});

	test("after its issuer loses the role, even when the role returns", async () => {
		const mariaCookie = await shop.register("maria", "administrator");
		const code = await issueCode(petroId, mariaCookie);
		await correct(3, { role: "manager" });
		await expectRefusal(confirmReset(code));
		await correct(3, { role: "administrator" });

		await expectRefusal(confirmReset(code));
	});
});

describe("a code keeps working", () => {
	test("after changes of the employee's role and contacts", async () => {
		const code = await issueCode();
		await correct(petroId, {
			role: "manager",
			email: "new@example.com",
			phone: "+380509998877",
		});

		expect((await confirmReset(code)).status).toBe(204);
	});

	test("after other changes of its issuer and changes of another administrator", async () => {
		await shop.register("maria", "administrator");
		const code = await issueCode();
		await correct(administrator.id, {
			firstName: "Olha",
			role: "administrator",
		});
		await correct(3, { role: "worker" });

		expect((await confirmReset(code)).status).toBe(204);
	});
});

describe("a change while the password is being hashed", () => {
	test.each<[string, () => unknown]>([
		["another code", () => issueCode()],
		["a deactivation", () => changeAccess(petroId, "deactivate")],
		["the issuer's deactivation", () => changeAccess(3, "deactivate")],
		["the issuer's lost role", () => correct(3, { role: "worker" })],
		// Зміна напряму в базі коду не відкликає: працює лише перевірка в транзакції
		[
			"a deactivation without a withdrawal",
			() => shop.setDeactivatedAt(petroId, new Date()),
		],
		[
			"the issuer's deactivation without a withdrawal",
			() => shop.setDeactivatedAt(3, new Date()),
		],
		[
			"the issuer's lost role without a withdrawal",
			() => shop.setRole(3, "manager"),
		],
	])("refuses the reset and keeps the password: %s", async (_name, change) => {
		const mariaCookie = await shop.register("maria", "administrator");
		const code = await issueCode(petroId, mariaCookie);
		changeWhileHashing(change);

		await expectRefusal(confirmReset(code));

		await changeAccess(petroId, "activate");
		expect((await signIn("petro")).status).toBe(200);
		expect((await signIn("petro", newPassword)).status).toBe(401);
	});
});

test("a reset prevents a session for a sign-in with the old password that is in progress", async () => {
	const code = await issueCode();
	const verify = argon2.verify;
	vi.spyOn(argon2, "verify").mockImplementationOnce(async (...args) => {
		const matches = await verify(...args);
		expect((await confirmReset(code)).status).toBe(204);
		return matches;
	});

	expect((await signIn("petro")).status).toBe(401);
});

test("a failure during the reset changes nothing", async () => {
	const code = await issueCode();
	// Збій видалення сесій має скасувати вже записаний пароль і використання коду
	shop.db.$client.exec(
		"CREATE TRIGGER fail BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'failure'); END",
	);

	expect((await confirmReset(code)).status).toBe(500);

	shop.db.$client.exec("DROP TRIGGER fail");
	expect(await sessionStatus(petroCookie)).toBe(200);
	expect((await signIn("petro")).status).toBe(200);
	expect((await confirmReset(code)).status).toBe(204);
});

describe("the limit of failed attempts", () => {
	async function failAttempts(attempts: number, address = "203.0.113.1") {
		const statuses: number[] = [];
		for (let attempt = 0; attempt < attempts; attempt += 1) {
			const response = await confirmReset(unknownCode).set(
				"X-Forwarded-For",
				address,
			);
			statuses.push(response.status);
		}
		return statuses;
	}
	const refusals = (attempts: number) => Array(attempts).fill(401);

	test("refuses even a good code after 100 attempts, for 15 minutes", async () => {
		setTime("2026-03-01T10:00:00Z");
		administratorCookie = await shop.signIn("olena-koval");
		const code = await issueCode();
		const first = await confirmReset(unknownCode);
		expect(first.get("RateLimit")).toContain("r=99;");
		expect(first.get("RateLimit-Policy")).toContain("q=100; w=900;");
		expect(await failAttempts(99)).toEqual(refusals(99));

		const response = await confirmReset(code);

		expect(response.status).toBe(429);
		expect(response.body).toEqual({
			error: {
				message: "Too many failed password reset attempts, try again later",
			},
		});
		expect(response.get("Retry-After")).toBe("900");
		setTime("2026-03-01T10:14:59Z");
		expect((await confirmReset(code)).status).toBe(429);
		setTime("2026-03-01T10:15:00Z");
		expect(await failAttempts(1)).toEqual([401]);
	});

	test("does not count responses with 204 and 400", async () => {
		await failAttempts(99);
		const code = await issueCode();
		for (let attempt = 0; attempt < 3; attempt += 1) {
			expect((await confirmReset(code, "")).status).toBe(400);
		}
		expect((await confirmReset(code)).status).toBe(204);

		expect(await failAttempts(2)).toEqual([401, 429]);
	});

	test("is separate from the limits of sign-in, which a reset does not clear", async () => {
		for (let attempt = 0; attempt < 10; attempt += 1) {
			await signIn("petro", "wrong password");
		}
		expect((await signIn("petro")).status).toBe(429);
		expect((await confirmReset(await issueCode())).status).toBe(204);
		expect((await signIn("petro", newPassword)).status).toBe(429);

		expect(await failAttempts(101)).toEqual([...refusals(100), 429]);
		expect((await signIn(administrator.username)).status).toBe(200);
	});

	test("ignores a forwarded address by default", async () => {
		await failAttempts(100);

		expect(await failAttempts(1, "203.0.113.2")).toEqual([429]);
	});

	test("uses the address added by a trusted proxy and groups IPv6 addresses", async () => {
		app = createApp({ db: shop.db, logger: silentLogger, trustProxy: 1 });
		await failAttempts(100);
		expect(await failAttempts(1, "203.0.113.2")).toEqual([401]);
		// Початок списку надсилає клієнт, проксі додає лише останню адресу
		expect(await failAttempts(1, "203.0.113.9, 203.0.113.1")).toEqual([429]);

		await failAttempts(100, "2001:db8:0:1::1");
		expect(await failAttempts(1, "2001:db8:0:2::1")).toEqual([429]);
		expect(await failAttempts(1, "2001:db8:0:100::1")).toEqual([401]);
	});
});

test("the removed request endpoint responds like every unknown address", async () => {
	const post = () =>
		request(app)
			.post("/auth/password-reset/request")
			.send({ email: "petro@example.com" });

	expect((await post()).status).toBe(401);
	expect((await post().set("Cookie", petroCookie)).status).toBe(404);
});

test("the log has the ids, but no codes, passwords and contacts", async () => {
	let log = "";
	app = createApp({
		db: shop.db,
		logger: pino({ level: "trace" }, { write: (line) => (log += line) }),
	});
	const code = await issueCode();
	await confirmReset(unknownCode);
	// Код, помилково надісланий в адресі, ще діє, тому теж не має потрапити в лог
	for (const path of [
		`${confirmPath}?code=${code}`,
		`${confirmPath}/${code}`,
		`/auth/password-reset/${code}`,
		`/Auth/Password-Reset/Confirm?${code}`,
	]) {
		expect((await request(app).post(path).send({})).status).toBe(401);
	}
	expect((await confirmReset(code)).status).toBe(204);
	const withdrawn = await issueCode();
	changeWhileHashing(() => changeAccess(petroId, "deactivate"));
	await expectRefusal(confirmReset(withdrawn));

	const ids = '"employeeId":2,"way":"administrator","administratorId":1';
	expect(log).toContain(`${ids},"msg":"Reset code issued"`);
	expect(log).toContain(`${ids},"msg":"Password reset"`);
	expect(log).toContain(
		'"employeeId":2,"reason":"unusable code","msg":"Password reset refused"',
	);
	expect(log).toContain('"url":"/auth/password-reset/confirm"');
	for (const secret of [
		code,
		withdrawn,
		unknownCode,
		newPassword,
		"petro@example.com",
		"+380501112233",
	]) {
		expect(log).not.toContain(secret);
	}
});
