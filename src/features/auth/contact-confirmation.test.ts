import { pino } from "pino";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import type { DatabaseConnection } from "../../shared/db/database.js";
import { createEmailSender } from "../../shared/email/email-sender.js";
import {
	emailCode,
	startMailServer,
} from "../../shared/testing/mail-server.js";
import {
	administrator,
	createTestDatabase,
	password,
	sessionCookie,
	silentLogger,
} from "../../shared/testing/test-app.js";
import { employees } from "../employees/schema.js";

let connection: DatabaseConnection;
let mail: Awaited<ReturnType<typeof startMailServer>>;
let app: ReturnType<typeof createApp>;
let cookie: string;

beforeEach(async () => {
	connection = await createTestDatabase("contact-confirmation");
	mail = await startMailServer();
	app = createApp({
		db: connection.db,
		logger: silentLogger,
		sendEmail: mail.sendEmail,
	});
	cookie = await signIn("olena-koval");
});

afterEach(async () => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	await mail.close();
	connection.close();
});

async function signIn(login: string) {
	const response = await request(app)
		.post("/auth/login")
		.send({ login, password });
	expect(response.status).toBe(200);
	return sessionCookie(response);
}

function requestCode(contact = "email", session = cookie) {
	return request(app)
		.post(`/auth/contacts/${contact}/code`)
		.set("Cookie", session);
}

function confirm(body: object, contact = "email", session = cookie) {
	return request(app)
		.post(`/auth/contacts/${contact}/confirm`)
		.set("Cookie", session)
		.send(body);
}

function get(path: string, session = cookie) {
	return request(app).get(path).set("Cookie", session);
}

describe("email confirmation", () => {
	test("accepts the code from the email", async () => {
		const requested = await requestCode();

		expect(requested.status).toBe(202);
		expect(requested.text).toBe("");
		expect(mail.emails).toHaveLength(1);
		const [email] = mail.emails;
		expect(email?.from).toBe("shop@example.com");
		expect(email?.to).toEqual(["olena@example.com"]);
		expect(email?.raw).toContain("Subject: Your confirmation code");

		const confirmed = await confirm({ code: emailCode(email) });

		const confirmedAdministrator = { ...administrator, emailConfirmed: true };
		expect(confirmed.status).toBe(200);
		expect(confirmed.body).toEqual(confirmedAdministrator);
		expect((await get("/auth/me")).body).toEqual(confirmedAdministrator);
		expect((await get("/employees")).body.employees).toEqual([
			confirmedAdministrator,
		]);
	});
});

const invalidCode = { error: { message: "Invalid or expired code" } };

// Підміняємо лише Date: таймери потрібні справжньому HTTP-з'єднанню
function setTime(time: string) {
	vi.useFakeTimers({ toFake: ["Date"], now: new Date(time) });
}

async function changeContacts(contacts: object) {
	const response = await request(app)
		.patch(`/employees/${administrator.id}/contacts`)
		.set("Cookie", cookie)
		.send(contacts);
	expect(response.status).toBe(200);
}

async function receiveCode(session = cookie) {
	expect((await requestCode("email", session)).status).toBe(202);
	return emailCode(mail.emails.at(-1));
}

function wrongCode(code: string) {
	return code === "000000" ? "000001" : "000000";
}

describe("a confirmation code", () => {
	async function expectRefusal(code: string) {
		const response = await confirm({ code });
		expect(response.status).toBe(400);
		expect(response.body).toEqual(invalidCode);
	}

	async function expectUnconfirmed() {
		expect((await get("/auth/me")).body).toEqual(administrator);
	}

	test("is refused before any request", async () => {
		await expectRefusal("123456");
		await expectUnconfirmed();
	});

	test("works once", async () => {
		const code = await receiveCode();
		expect((await confirm({ code })).status).toBe(200);

		await expectRefusal(code);
	});

	test("expires after 10 minutes", async () => {
		setTime("2026-03-01T10:00:00Z");
		const code = await receiveCode();

		setTime("2026-03-01T10:10:00Z");
		await expectRefusal(code);
		await expectUnconfirmed();
		setTime("2026-03-01T10:09:59Z");
		expect((await confirm({ code })).status).toBe(200);
	});

	test("is replaced by a new request", async () => {
		setTime("2026-03-01T10:00:00Z");
		const first = await receiveCode();
		setTime("2026-03-01T10:01:00Z");
		const second = await receiveCode();

		// Два випадкові коди можуть збігтися, тоді заміну не перевірити
		if (first !== second) await expectRefusal(first);
		expect((await confirm({ code: second })).status).toBe(200);
	});

	test("survives four failed attempts", async () => {
		const code = await receiveCode();
		for (let attempt = 0; attempt < 4; attempt += 1) {
			await expectRefusal(wrongCode(code));
		}

		expect((await confirm({ code })).status).toBe(200);
	});

	test("is deleted after five failed attempts of any form", async () => {
		const code = await receiveCode();
		for (const attempt of [wrongCode(code), "", "abc", `${code}0`, "1"]) {
			await expectRefusal(attempt);
		}

		await expectRefusal(code);
		await expectUnconfirmed();
	});

	test("must be a string, otherwise the attempt does not count", async () => {
		const code = await receiveCode();
		for (const body of [{}, [], { code: 1 }, { code: null }, {}]) {
			const response = await confirm(body);
			expect(response.status).toBe(400);
			expect(response.body.error.message).toBe("Invalid request");
		}
		const missing = await confirm({});
		expect(missing.body.error.fields).toEqual({ code: "Required" });

		expect((await confirm({ code })).status).toBe(200);
	});

	test("belongs to one employee", async () => {
		const code = await receiveCode();
		await registerPetro();
		const petroCookie = await signIn("petro");

		const response = await confirm({ code }, "email", petroCookie);

		expect(response.status).toBe(400);
		expect(response.body).toEqual(invalidCode);
	});

	test("does not confirm an address that it was not sent to", async () => {
		const code = await receiveCode();
		await changeContacts({ email: "new@example.com" });

		await expectRefusal(code);
		expect((await get("/auth/me")).body.emailConfirmed).toBe(false);
	});

	test("is deleted with the change of the email, even when the old one returns", async () => {
		const code = await receiveCode();
		await changeContacts({ email: "new@example.com" });
		await changeContacts({ email: administrator.email });

		await expectRefusal(code);
		await expectUnconfirmed();
	});

	test("survives a change of the phone number and an equal email", async () => {
		const code = await receiveCode();
		await changeContacts({
			email: "OLENA@example.com",
			phone: "+380509998877",
		});

		expect((await confirm({ code })).status).toBe(200);
	});

	test("confirms the changed address after a new request", async () => {
		setTime("2026-03-01T10:00:00Z");
		await confirm({ code: await receiveCode() });
		await changeContacts({ email: "new@example.com" });

		setTime("2026-03-01T10:01:00Z");
		const code = await receiveCode();
		expect(mail.emails.at(-1)?.to).toEqual(["new@example.com"]);
		const confirmed = await confirm({ code });

		expect(confirmed.status).toBe(200);
		expect(confirmed.body).toEqual({
			...administrator,
			email: "new@example.com",
			emailConfirmed: true,
		});
	});

	test("does not work after deactivation, even when access returns", async () => {
		await registerPetro();
		const code = await receiveCode(await signIn("petro"));
		for (const action of ["deactivate", "activate"]) {
			const response = await request(app)
				.post(`/employees/2/${action}`)
				.set("Cookie", cookie);
			expect(response.status).toBe(200);
		}

		const response = await confirm({ code }, "email", await signIn("petro"));

		expect(response.status).toBe(400);
		expect(response.body).toEqual(invalidCode);
	});
});

describe("code requests", () => {
	const limitReached = {
		error: { message: "Too many code requests, try again later" },
	};

	test("are limited to one per minute", async () => {
		setTime("2026-03-01T10:00:00Z");
		await receiveCode();

		setTime("2026-03-01T10:00:59Z");
		const refused = await requestCode();
		expect(refused.status).toBe(429);
		expect(refused.body).toEqual(limitReached);
		expect(refused.get("Retry-After")).toBe("1");
		expect(mail.emails).toHaveLength(1);

		setTime("2026-03-01T10:01:00Z");
		expect((await requestCode()).status).toBe(202);
	});

	test("are limited to five per hour", async () => {
		for (const minute of ["00", "01", "02", "03", "04"]) {
			setTime(`2026-03-01T10:${minute}:00Z`);
			expect((await requestCode()).status).toBe(202);
		}

		setTime("2026-03-01T10:59:59Z");
		const refused = await requestCode();
		expect(refused.status).toBe(429);
		expect(refused.body).toEqual(limitReached);
		setTime("2026-03-01T11:01:00Z");
		expect((await requestCode()).status).toBe(202);
	});

	test("are limited to five in any 60 minutes, not in each separate hour", async () => {
		for (const minute of ["00", "56", "57", "58", "59"]) {
			setTime(`2026-03-01T10:${minute}:00Z`);
			expect((await requestCode()).status).toBe(202);
		}
		// Перший запит уже поза останньою годиною, решта чотири ще в ній
		setTime("2026-03-01T11:00:00Z");
		expect((await requestCode()).status).toBe(202);

		setTime("2026-03-01T11:01:00Z");
		const refused = await requestCode();
		expect(refused.status).toBe(429);
		expect(refused.get("Retry-After")).toBe("3300");
		setTime("2026-03-01T11:55:59Z");
		expect((await requestCode()).status).toBe(429);
		// Відмови не рахуються в годинний ліміт: запит о 10:56 уже звільнив місце
		setTime("2026-03-01T11:57:00Z");
		expect((await requestCode()).status).toBe(202);
	});

	test("refused by the limit keep the current code", async () => {
		const code = await receiveCode();
		expect((await requestCode()).status).toBe(429);

		expect((await confirm({ code })).status).toBe(200);
	});

	test("are limited across the sessions of one employee, not for a colleague", async () => {
		await receiveCode();
		await registerPetro();

		const sameEmployee = await requestCode(
			"email",
			await signIn("olena-koval"),
		);
		expect(sameEmployee.status).toBe(429);
		const colleague = await requestCode("email", await signIn("petro"));
		expect(colleague.status).toBe(202);
	});

	test("cannot avoid the limit in parallel", async () => {
		const responses = await Promise.all(
			Array.from({ length: 5 }, () => requestCode()),
		);

		const statuses = responses.map(({ status }) => status).sort();
		expect(statuses).toEqual([202, 429, 429, 429, 429]);
		expect(mail.emails).toHaveLength(1);
	});

	test("are refused for a confirmed email", async () => {
		await confirm({ code: await receiveCode() });

		const response = await requestCode();

		expect(response.status).toBe(409);
		expect(response.body).toEqual({
			error: { message: "This contact is already confirmed" },
		});
	});

	test("are refused when the session ends before the code is saved", async () => {
		const transaction = connection.db.transaction.bind(connection.db);
		vi.spyOn(connection.db, "transaction").mockImplementationOnce((...args) => {
			connection.db.update(employees).set({ deactivatedAt: new Date() }).run();
			return transaction(...args);
		});

		const response = await requestCode();

		expect(response.status).toBe(401);
		expect(mail.emails).toHaveLength(0);
	});

	test.each(["code", "confirm"])(
		"do not find an unknown contact: %s",
		async (action) => {
			const response = await request(app)
				.post(`/auth/contacts/address/${action}`)
				.set("Cookie", cookie)
				.send({ code: "123456" });

			expect(response.status).toBe(404);
			expect(response.body).toEqual({ error: { message: "Not found" } });
		},
	);

	test.each(["code", "confirm"])("need a session: %s", async (action) => {
		const response = await request(app).post(`/auth/contacts/email/${action}`);

		expect(response.status).toBe(401);
	});
});

describe("without the service", () => {
	const unavailable = {
		error: { message: "Confirmation of this contact is not available" },
	};

	test("a phone code is not available and does not use up the limit", async () => {
		for (let attempt = 0; attempt < 2; attempt += 1) {
			const response = await requestCode("phone");
			expect(response.status).toBe(503);
			expect(response.body).toEqual(unavailable);
		}
	});

	test("the application warns at the start and email codes are not available", async () => {
		const log = captureLog();
		app = createApp({ db: connection.db, logger: log.logger });
		expect(log.text()).toContain("SMTP is not configured");

		const response = await requestCode();

		expect(response.status).toBe(503);
		expect(response.body).toEqual(unavailable);
	});
});

describe("when the email is not accepted", () => {
	const notSent = {
		error: { message: "The code could not be sent, try again later" },
	};

	test("the response is 502, the cause is logged and the request counts", async () => {
		const refusing = await startMailServer(() => {
			throw new Error("Mailbox is full");
		});
		const log = captureLog();
		app = createApp({
			db: connection.db,
			logger: log.logger,
			sendEmail: refusing.sendEmail,
		});

		const response = await requestCode();
		const repeated = await requestCode();
		await refusing.close();

		expect(response.status).toBe(502);
		expect(response.body).toEqual(notSent);
		expect(log.text()).toContain("Mailbox is full");
		expect(repeated.status).toBe(429);
	});

	test("the response is 502 when the server is unreachable", async () => {
		await mail.close();
		const log = captureLog();
		app = createApp({
			db: connection.db,
			logger: log.logger,
			sendEmail: mail.sendEmail,
		});

		const response = await requestCode();

		expect(response.status).toBe(502);
		expect(response.body).toEqual(notSent);
		expect(log.text()).toContain("ECONNREFUSED");
	});

	test("the code still works if the email arrived", async () => {
		let code = "";
		const failing = await startMailServer((email) => {
			code = emailCode(email);
			throw new Error("Failed after delivery");
		});
		app = createApp({
			db: connection.db,
			logger: silentLogger,
			sendEmail: failing.sendEmail,
		});

		expect((await requestCode()).status).toBe(502);
		await failing.close();

		expect((await confirm({ code })).status).toBe(200);
	});

	test("the password is not sent over an unencrypted connection", async () => {
		const attempts: unknown[] = [];
		const plain = await startMailServer(() => {}, {
			disabledCommands: ["STARTTLS"],
			allowInsecureAuth: true,
			onAuth: (auth, _session, done) => {
				attempts.push(auth.username);
				done(null, { user: auth.username });
			},
		});
		app = createApp({
			db: connection.db,
			logger: silentLogger,
			sendEmail: createEmailSender({
				...plain.smtp,
				credentials: { user: "shop", password: "smtp secret" },
			}),
		});

		const response = await requestCode();
		await plain.close();

		expect(response.status).toBe(502);
		expect(attempts).toEqual([]);
		expect(plain.emails).toEqual([]);
	});
});

test("the log contains no codes, even when the email server repeats them", async () => {
	const log = captureLog();
	const codes: string[] = [];
	const echoing = await startMailServer((email) => {
		codes.push(emailCode(email));
		if (codes.length > 1) throw new Error(`Rejected as spam: ${codes[1]}`);
	});
	app = createApp({
		db: connection.db,
		logger: log.logger,
		sendEmail: echoing.sendEmail,
	});
	setTime("2026-03-01T10:00:00Z");
	expect((await requestCode()).status).toBe(202);
	const sent = emailCode(echoing.emails[0]);
	expect((await confirm({ code: wrongCode(sent) })).status).toBe(400);
	expect((await confirm({ code: sent })).status).toBe(200);

	await registerPetro();
	const refused = await requestCode("email", await signIn("petro"));
	await echoing.close();

	expect(refused.status).toBe(502);
	expect(log.text()).toContain("Rejected as spam: [code]");
	expect(codes).toHaveLength(2);
	for (const code of codes) expect(log.text()).not.toContain(code);
});

function captureLog() {
	let text = "";
	return {
		logger: pino({ level: "trace" }, { write: (line) => (text += line) }),
		text: () => text,
	};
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
