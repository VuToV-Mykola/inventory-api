import argon2 from "argon2";
import { pino } from "pino";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import type { DatabaseConnection } from "../../shared/db/database.js";
import { startContactServices } from "../../shared/testing/contact-services.js";
import {
	resetToken,
	startMailServer,
} from "../../shared/testing/mail-server.js";
import {
	administrator,
	createTestDatabase,
	password,
	sessionCookie,
	silentLogger,
} from "../../shared/testing/test-app.js";

const passwordResetUrl = "https://inventory.example.com/reset?lang=en";
const newPassword = "a brand new passphrase";

let connection: DatabaseConnection;
let services: Awaited<ReturnType<typeof startContactServices>>;
let app: ReturnType<typeof createApp>;
let cookie: string;

beforeEach(async () => {
	connection = await createTestDatabase("password-reset");
	services = await startContactServices(connection.db);
	app = createApp({
		db: connection.db,
		logger: silentLogger,
		passwordResetUrl,
		...services.senders,
	});
	cookie = sessionCookie(await signIn("olena-koval"));
	await services.confirmEmail(app, cookie);
	services.emails.length = 0;
});

afterEach(async () => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	await services.close();
	connection.close();
});

function signIn(login: string, secret = password) {
	return request(app).post("/auth/login").send({ login, password: secret });
}

function requestReset(body: object = { email: "olena@example.com" }) {
	return request(app).post("/auth/password-reset/request").send(body);
}

function confirmReset(token: string, secret = newPassword) {
	return request(app)
		.post("/auth/password-reset/confirm")
		.send({ token, newPassword: secret });
}

// Відповідь не чекає на лист, тому на нього чекає тест
async function nextEmail(number = 1) {
	await vi.waitFor(() => expect(services.emails).toHaveLength(number), 5000);
	return services.emails[number - 1];
}

test("an employee sets a new password with the link from the email", async () => {
	const other = sessionCookie(await signIn("olena-koval"));

	const requested = await requestReset({ email: " OLENA@example.com " });

	expect(requested.status).toBe(202);
	expect(requested.text).toBe("");
	const email = await nextEmail();
	expect(email?.from).toBe("shop@example.com");
	expect(email?.to).toEqual(["olena@example.com"]);
	expect(email?.raw).toContain("Subject: Reset your password");
	const token = resetToken(email);
	expect(email?.text).toContain(
		`https://inventory.example.com/reset?lang=en&token=${token}`,
	);
	expect(token).toMatch(/^[\w-]{43}$/);

	const confirmed = await confirmReset(token);

	expect(confirmed.status).toBe(204);
	expect(confirmed.get("Set-Cookie")).toBeUndefined();
	for (const session of [cookie, other]) {
		const me = await request(app).get("/auth/me").set("Cookie", session);
		expect(me.status).toBe(401);
	}
	expect((await signIn("olena-koval")).status).toBe(401);
	expect((await signIn("olena-koval", newPassword)).status).toBe(200);
});

const invalidLink = { error: { message: "Invalid or expired link" } };

// Підміняємо лише Date: таймери потрібні справжньому HTTP-з'єднанню
function setTime(time: string) {
	vi.useFakeTimers({ toFake: ["Date"], now: new Date(time) });
}

async function receiveToken(email = administrator.email) {
	const number = services.emails.length + 1;
	expect((await requestReset({ email })).status).toBe(202);
	return resetToken(await nextEmail(number));
}

async function expectRefusal(token: string) {
	const response = await confirmReset(token);
	expect(response.status).toBe(400);
	expect(response.body).toEqual(invalidLink);
}

async function registerPetro() {
	const response = await request(app)
		.post("/employees")
		.set("Cookie", cookie)
		.send({
			firstName: "Petro",
			lastName: "Bondar",
			username: "petro",
			email: "petro@example.com",
			phone: "+380501112233",
			role: "worker",
			password,
		});
	expect(response.status).toBe(201);
}

async function confirmPetroEmail() {
	await services.confirmEmail(app, sessionCookie(await signIn("petro")));
	services.emails.length = 0;
}

async function changeAccess(action: "deactivate" | "activate") {
	const response = await request(app)
		.post(`/employees/2/${action}`)
		.set("Cookie", cookie);
	expect(response.status).toBe(200);
}

async function changeContacts(contacts: object) {
	const response = await request(app)
		.patch(`/employees/${administrator.id}/contacts`)
		.set("Cookie", cookie)
		.send(contacts);
	expect(response.status).toBe(200);
}

function captureLog() {
	let text = "";
	return {
		logger: pino({ level: "trace" }, { write: (line) => (text += line) }),
		text: () => text,
	};
}

describe("a reset request", () => {
	test.each<[string, string, () => Promise<void>]>([
		["an unknown", "nobody@example.com", async () => {}],
		["an unconfirmed", "petro@example.com", registerPetro],
		[
			"a deactivated employee's",
			"petro@example.com",
			async () => {
				await registerPetro();
				await confirmPetroEmail();
				await changeAccess("deactivate");
			},
		],
	])(
		"sends nothing to %s email and does not show it",
		async (_name, email, prepare) => {
			await prepare();

			const response = await requestReset({ email });

			expect(response.status).toBe(202);
			expect(response.text).toBe("");
			// Цей лист надсилається пізніше, тож зайвий прийшов би раніше за нього
			await receiveToken();
			expect(services.emails.map(({ to }) => to)).toEqual([
				[administrator.email],
			]);
		},
	);

	test("does not wait for the email to be sent", async () => {
		let accept = () => {};
		const accepted = new Promise<void>((resolve) => {
			accept = resolve;
		});
		const slow = await startMailServer(() => accepted);
		app = createApp({
			db: connection.db,
			logger: silentLogger,
			passwordResetUrl,
			sendEmail: slow.sendEmail,
		});

		const response = await requestReset();

		expect(response.status).toBe(202);
		expect(slow.emails).toHaveLength(0);
		accept();
		await vi.waitFor(() => expect(slow.emails).toHaveLength(1), 5000);
		await slow.close();
	});

	test.each([
		[{}, "Required"],
		[{ email: 1 }, "Required"],
		[{ email: "olena" }, "Must be a valid email address"],
	])("names the invalid email in %j", async (body, message) => {
		const response = await requestReset(body);

		expect(response.status).toBe(400);
		expect(response.body).toEqual({
			error: { message: "Invalid request", fields: { email: message } },
		});
	});
});

describe("a reset link", () => {
	test("works once", async () => {
		const token = await receiveToken();
		expect((await confirmReset(token)).status).toBe(204);

		await expectRefusal(token);
		expect((await signIn("olena-koval", newPassword)).status).toBe(200);
	});

	test("works once for parallel requests", async () => {
		const token = await receiveToken();

		const responses = await Promise.all([
			confirmReset(token),
			confirmReset(token),
		]);

		expect(responses.map(({ status }) => status).sort()).toEqual([204, 400]);
	});

	test("expires after one hour", async () => {
		setTime("2026-03-01T10:00:00Z");
		const token = await receiveToken();

		setTime("2026-03-01T11:00:00Z");
		await expectRefusal(token);
		setTime("2026-03-01T10:59:59Z");
		expect((await confirmReset(token)).status).toBe(204);
	});

	test("is replaced by a newer request", async () => {
		const first = await receiveToken();
		const second = await receiveToken();

		await expectRefusal(first);
		expect((await confirmReset(second)).status).toBe(204);
	});

	test("is refused when it is made up, without hashing the password", async () => {
		const hash = vi.spyOn(argon2, "hash");

		await expectRefusal("made-up");

		expect(hash).not.toHaveBeenCalled();
	});

	test("survives an invalid new password", async () => {
		const token = await receiveToken();
		for (const invalid of ["a".repeat(11), "a".repeat(129)]) {
			const response = await confirmReset(token, invalid);
			expect(response.status).toBe(400);
			expect(Object.keys(response.body.error.fields)).toEqual(["newPassword"]);
		}

		expect((await confirmReset(token)).status).toBe(204);
	});

	test("needs a token and a new password", async () => {
		const response = await request(app).post("/auth/password-reset/confirm");

		expect(response.status).toBe(400);
		expect(response.body).toEqual({
			error: {
				message: "Invalid request",
				fields: { token: "Required", newPassword: "Required" },
			},
		});
	});

	test("accepts the forgotten password again", async () => {
		const token = await receiveToken();

		expect((await confirmReset(token, password)).status).toBe(204);
		expect((await signIn("olena-koval")).status).toBe(200);
	});

	test("changes only its own employee", async () => {
		await registerPetro();
		await confirmPetroEmail();
		const token = await receiveToken("petro@example.com");

		expect((await confirmReset(token)).status).toBe(204);

		const me = await request(app).get("/auth/me").set("Cookie", cookie);
		expect(me.status).toBe(200);
		expect((await signIn("olena-koval")).status).toBe(200);
		expect((await signIn("petro", newPassword)).status).toBe(200);
	});

	test("stops working after a password change", async () => {
		const token = await receiveToken();
		const change = await request(app)
			.post("/auth/password")
			.set("Cookie", cookie)
			.send({ currentPassword: password, newPassword: "another passphrase" });
		expect(change.status).toBe(204);

		await expectRefusal(token);
	});

	test("stops working after a change of the email, even when the old one returns", async () => {
		const token = await receiveToken();
		await changeContacts({ email: "new@example.com" });
		await changeContacts({ email: administrator.email });

		await expectRefusal(token);
	});

	test("survives a change of the phone number and an equal email", async () => {
		const token = await receiveToken();
		await changeContacts({
			email: "OLENA@example.com",
			phone: "+380509998877",
		});

		expect((await confirmReset(token)).status).toBe(204);
	});

	test("stops working after deactivation, even when access returns", async () => {
		await registerPetro();
		await confirmPetroEmail();
		const token = await receiveToken("petro@example.com");
		await changeAccess("deactivate");
		await changeAccess("activate");

		await expectRefusal(token);
		expect((await signIn("petro")).status).toBe(200);
	});

	test("changes nothing when the employee is deactivated during the reset", async () => {
		await registerPetro();
		await confirmPetroEmail();
		const token = await receiveToken("petro@example.com");
		const hash = argon2.hash;
		vi.spyOn(argon2, "hash").mockImplementationOnce(async (...args) => {
			await changeAccess("deactivate");
			return hash(...args);
		});

		await expectRefusal(token);
		await changeAccess("activate");
		expect((await signIn("petro")).status).toBe(200);
	});

	test("prevents a session for a sign-in with the old password that is in progress", async () => {
		const token = await receiveToken();
		const verify = argon2.verify;
		vi.spyOn(argon2, "verify").mockImplementationOnce(async (...args) => {
			const matches = await verify(...args);
			expect((await confirmReset(token)).status).toBe(204);
			return matches;
		});

		expect((await signIn("olena-koval")).status).toBe(401);
	});
});

describe("reset request limits", () => {
	const limitReached = {
		error: { message: "Too many password reset requests, try again later" },
	};

	async function requestResets(email: string, requests: number) {
		for (let number = 0; number < requests; number += 1) {
			expect((await requestReset({ email })).status).toBe(202);
		}
	}

	test.each(["olena@example.com", "nobody@example.com"])(
		"refuse %s after 10 requests, for 15 minutes",
		async (email) => {
			setTime("2026-03-01T10:00:00Z");
			await requestResets(email, 5);
			await requestResets(email.toUpperCase(), 5);

			const response = await requestReset({ email });

			expect(response.status).toBe(429);
			expect(response.body).toEqual(limitReached);
			expect(response.get("Retry-After")).toBe("900");
			await requestResets("petro@example.com", 1);
			setTime("2026-03-01T10:15:00Z");
			await requestResets(email, 1);
		},
	);

	test("refuse every request from an IP address after 100, even invalid ones", async () => {
		await Promise.all(
			Array.from({ length: 9 }, (_, index) =>
				requestResets(`employee-${index}@example.com`, 10),
			),
		);
		for (let number = 0; number < 10; number += 1) {
			expect((await requestReset({})).status).toBe(400);
		}

		const response = await requestReset();

		expect(response.status).toBe(429);
		expect(response.body).toEqual(limitReached);
	});

	test("are separate from the sign-in limits", async () => {
		for (let attempt = 0; attempt < 10; attempt += 1) {
			await signIn(administrator.email, "wrong password");
		}
		expect((await signIn(administrator.email)).status).toBe(429);

		await requestResets(administrator.email, 10);
		expect((await signIn("olena-koval")).status).toBe(200);
	});

	test("write the reason to the log, without the email", async () => {
		const log = captureLog();
		app = createApp({
			db: connection.db,
			logger: log.logger,
			passwordResetUrl,
			...services.senders,
		});
		await requestResets("nobody@example.com", 10);
		await requestReset({ email: "nobody@example.com" });

		expect(log.text()).toContain(
			'"reason":"email limit","msg":"Password reset request refused"',
		);
		expect(log.text()).not.toContain("nobody@example.com");
	});
});

test("without SMTP the application warns at the start and every request responds 503", async () => {
	const log = captureLog();
	app = createApp({ db: connection.db, logger: log.logger });
	expect(log.text()).toContain(
		"SMTP is not configured: email confirmation and password reset are not available",
	);

	for (const body of [{ email: administrator.email }, {}]) {
		const response = await requestReset(body);
		expect(response.status).toBe(503);
		expect(response.body).toEqual({
			error: { message: "Password reset is not available" },
		});
	}
});

describe("the log", () => {
	test("explains why no email was sent, without the address", async () => {
		await registerPetro();
		const log = captureLog();
		app = createApp({
			db: connection.db,
			logger: log.logger,
			passwordResetUrl,
			...services.senders,
		});

		await requestReset({ email: "nobody@example.com" });
		await requestReset({ email: "petro@example.com" });
		await confirmPetroEmail();
		await changeAccess("deactivate");
		await requestReset({ email: "petro@example.com" });

		await vi.waitFor(() => {
			expect(log.text()).toContain('"reason":"unknown email"');
			expect(log.text()).toContain(
				'"employeeId":2,"reason":"email is not confirmed"',
			);
			expect(log.text()).toContain(
				'"employeeId":2,"reason":"employee is deactivated"',
			);
		});
		expect(log.text()).not.toContain("@example.com");
	});

	test("contains a sending failure, but no tokens and passwords", async () => {
		const log = captureLog();
		const tokens: string[] = [];
		const echoing = await startMailServer((email) => {
			tokens.push(resetToken(email));
			if (tokens.length > 1) throw new Error(`Rejected link: ${tokens[1]}`);
		});
		app = createApp({
			db: connection.db,
			logger: log.logger,
			passwordResetUrl,
			sendEmail: echoing.sendEmail,
		});
		expect((await requestReset()).status).toBe(202);
		await vi.waitFor(() => expect(tokens).toHaveLength(1), 5000);
		const [token = ""] = tokens;
		expect((await confirmReset(token)).status).toBe(204);
		expect((await confirmReset(token)).status).toBe(400);

		expect((await requestReset()).status).toBe(202);
		await vi.waitFor(
			() => expect(log.text()).toContain("Rejected link: [token]"),
			5000,
		);
		await echoing.close();

		expect(log.text()).toContain("Password reset link was not sent");
		expect(tokens).toHaveLength(2);
		for (const secret of [...tokens, newPassword]) {
			expect(log.text()).not.toContain(secret);
		}
	});

	test("contains no token when the email server repeats the encoded email", async () => {
		const log = captureLog();
		let token = "";
		let encodedLink = "";
		const echoing = await startMailServer((email) => {
			token = resetToken(email);
			encodedLink = email.raw.slice(email.raw.indexOf("https://"));
			throw new Error(`Rejected email: ${encodedLink}`);
		});
		app = createApp({
			db: connection.db,
			logger: log.logger,
			passwordResetUrl: "https://inventory.example.com/reset-password",
			sendEmail: echoing.sendEmail,
		});

		expect((await requestReset()).status).toBe(202);
		await vi.waitFor(
			() => expect(log.text()).toContain("Rejected email"),
			5000,
		);
		await echoing.close();

		// Токен розірвано переносом рядка, інакше тест нічого не перевіряє
		expect(encodedLink).not.toContain(token);
		expect(log.text()).toContain("[token]");
		expect(log.text()).not.toContain(token.slice(0, 6));
		expect(log.text()).not.toContain(token.slice(-6));
	});

	test("contains the cause when the email server is unreachable", async () => {
		const stopped = await startMailServer();
		await stopped.close();
		const log = captureLog();
		app = createApp({
			db: connection.db,
			logger: log.logger,
			passwordResetUrl,
			sendEmail: stopped.sendEmail,
		});

		expect((await requestReset()).status).toBe(202);

		await vi.waitFor(() => expect(log.text()).toContain("ECONNREFUSED"), 5000);
	});

	test("contains a failure of the database, and the response is still 202", async () => {
		const log = captureLog();
		app = createApp({
			db: connection.db,
			logger: log.logger,
			passwordResetUrl,
			...services.senders,
		});
		vi.spyOn(connection.db, "transaction").mockImplementationOnce(() => {
			throw new Error("Database is locked");
		});

		expect((await requestReset()).status).toBe(202);

		await vi.waitFor(() => expect(log.text()).toContain("Database is locked"));
	});
});
