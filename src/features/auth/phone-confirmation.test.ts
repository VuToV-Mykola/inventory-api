import { pino } from "pino";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import type { DatabaseConnection } from "../../shared/db/database.js";
import {
	emailCode,
	startMailServer,
} from "../../shared/testing/mail-server.js";
import {
	botToken,
	startTelegramServer,
	telegramCode,
} from "../../shared/testing/telegram-server.js";
import {
	administrator,
	createTestDatabase,
	password,
	sessionCookie,
	silentLogger,
} from "../../shared/testing/test-app.js";
import { startTelegramPolling } from "./telegram-chats.js";

let connection: DatabaseConnection;
let mail: Awaited<ReturnType<typeof startMailServer>>;
let telegram: Awaited<ReturnType<typeof startTelegramServer>>;
let stopPolling: () => Promise<void>;
let app: ReturnType<typeof createApp>;
let cookie: string;

beforeEach(async () => {
	connection = await createTestDatabase("phone-confirmation");
	mail = await startMailServer();
	telegram = await startTelegramServer();
	stopPolling = startTelegramPolling({
		db: connection.db,
		logger: silentLogger,
		bot: telegram.bot,
	});
	app = createApp({
		db: connection.db,
		logger: silentLogger,
		sendEmail: mail.sendEmail,
		telegramBot: telegram.bot,
	});
	const response = await request(app)
		.post("/auth/login")
		.send({ login: "olena-koval", password });
	expect(response.status).toBe(200);
	cookie = sessionCookie(response);
});

afterEach(async () => {
	vi.useRealTimers();
	await stopPolling();
	await telegram.close();
	await mail.close();
	connection.close();
});

const invalidCode = { error: { message: "Invalid or expired code" } };

function requestCode(contact: string) {
	return request(app)
		.post(`/auth/contacts/${contact}/code`)
		.set("Cookie", cookie);
}

function confirm(body: object, contact: string) {
	return request(app)
		.post(`/auth/contacts/${contact}/confirm`)
		.set("Cookie", cookie)
		.send(body);
}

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

function wrongCode(code: string) {
	return code === "000000" ? "000001" : "000000";
}

function captureLog() {
	let text = "";
	return {
		logger: pino({ level: "trace" }, { write: (line) => (text += line) }),
		text: () => text,
	};
}

describe("phone confirmation", () => {
	const { phone } = administrator;
	const notLinked = {
		error: {
			message:
				"Open https://t.me/inventory_shop_bot and share your phone number first",
		},
	};

	async function receivePhoneCode() {
		expect((await requestCode("phone")).status).toBe(202);
		return telegramCode(telegram.messages.at(-1));
	}

	async function expectNotLinked() {
		const response = await requestCode("phone");
		expect(response.status).toBe(409);
		expect(response.body).toEqual(notLinked);
	}

	test("accepts the code from the chat that shared the number", async () => {
		await telegram.shareContact(phone, 100);
		await telegram.shareContact("+380501112233", 200);

		const requested = await requestCode("phone");

		expect(requested.status).toBe(202);
		expect(requested.text).toBe("");
		const message = telegram.messages.at(-1);
		expect(message?.chat_id).toBe(100);
		expect(message?.text).toMatch(
			/^Your Inventory confirmation code is \d{6}\. It expires in 10 minutes\.$/,
		);

		const confirmed = await confirm({ code: telegramCode(message) }, "phone");

		const confirmedAdministrator = { ...administrator, phoneConfirmed: true };
		expect(confirmed.status).toBe(200);
		expect(confirmed.body).toEqual(confirmedAdministrator);
		const me = await request(app).get("/auth/me").set("Cookie", cookie);
		expect(me.body).toEqual(confirmedAdministrator);
	});

	test("needs a shared number first, and the refusal does not use up the limit", async () => {
		await expectNotLinked();
		await expectNotLinked();

		await telegram.shareContact(phone);

		expect((await requestCode("phone")).status).toBe(202);
	});

	test("accepts a shared number without the plus", async () => {
		await telegram.shareContact(phone.slice(1));

		expect((await requestCode("phone")).status).toBe(202);
	});

	test.each([
		["of another person", { user_id: 200 }],
		["without a Telegram account", {}],
	])("does not accept a contact %s", async (_name, owner) => {
		const reply = await telegram.write(100, {
			contact: { phone_number: phone, first_name: "Test", ...owner },
		});

		expect(reply.text).toContain("not your own phone number");
		await expectNotLinked();
	});

	// Переслана картка може містити номер, який людина вже не має
	test("does not accept a forwarded contact, even the sender's own", async () => {
		const reply = await telegram.write(100, {
			contact: { phone_number: phone, first_name: "Test", user_id: 100 },
			forward_origin: { type: "user", date: 0, sender_user: { id: 100 } },
		});

		expect(reply.text).toContain("not your own phone number");
		await expectNotLinked();
	});

	test("the bot offers a button that shares the number", async () => {
		const reply = await telegram.write(100, { text: "/start" });

		expect(reply.chat_id).toBe(100);
		expect(reply.reply_markup?.keyboard?.[0]?.[0]?.request_contact).toBe(true);
	});

	test("the bot does not answer in a group", async () => {
		const contact = { phone_number: phone, first_name: "Test", user_id: 100 };
		const group = { id: -5, type: "group" };
		void telegram.write(100, { contact }, group);
		await telegram.write(200, { text: "/start" });

		expect(telegram.messages).toHaveLength(1);
		await expectNotLinked();
	});

	test("the last account that shared the number receives the code", async () => {
		await telegram.shareContact(phone, 100);
		await telegram.shareContact(phone, 200);

		await receivePhoneCode();

		expect(telegram.messages.at(-1)?.chat_id).toBe(200);
	});

	test("an account that shared a new number does not receive codes for the old one", async () => {
		await telegram.shareContact(phone, 100);
		await telegram.shareContact("+380509998877", 100);

		await expectNotLinked();
	});

	test("has its own code and limits, separate from the email", async () => {
		await telegram.shareContact(phone);
		const code = await receivePhoneCode();
		expect((await requestCode("phone")).status).toBe(429);
		expect((await requestCode("email")).status).toBe(202);
		const emailCodeValue = emailCode(mail.emails.at(-1));

		if (code !== emailCodeValue) {
			expect((await confirm({ code }, "email")).status).toBe(400);
		}
		expect((await confirm({ code }, "phone")).status).toBe(200);
		expect((await requestCode("phone")).status).toBe(409);
	});

	test("the code expires after 10 minutes", async () => {
		await telegram.shareContact(phone);
		setTime("2026-03-01T10:00:00Z");
		const code = await receivePhoneCode();

		setTime("2026-03-01T10:10:00Z");
		const response = await confirm({ code }, "phone");

		expect(response.status).toBe(400);
		expect(response.body).toEqual(invalidCode);
	});

	test("the code is deleted after five failed attempts", async () => {
		await telegram.shareContact(phone);
		const code = await receivePhoneCode();
		for (let attempt = 0; attempt < 5; attempt += 1) {
			const refused = await confirm({ code: wrongCode(code) }, "phone");
			expect(refused.status).toBe(400);
		}

		expect((await confirm({ code }, "phone")).status).toBe(400);
	});

	test("the code is deleted with the change of the number, even when the old one returns", async () => {
		await telegram.shareContact(phone);
		const code = await receivePhoneCode();
		await changeContacts({ phone: "+380509998877" });
		await changeContacts({ phone });

		const response = await confirm({ code }, "phone");

		expect(response.status).toBe(400);
		expect(response.body).toEqual(invalidCode);
	});

	test("the changed number must be shared too", async () => {
		await telegram.shareContact(phone);
		await changeContacts({ phone: "+380509998877" });
		await expectNotLinked();

		await telegram.shareContact("+380509998877", 200);
		const code = await receivePhoneCode();

		expect(telegram.messages.at(-1)?.chat_id).toBe(200);
		expect((await confirm({ code }, "phone")).status).toBe(200);
	});
});

test("the application warns at the start and phone codes are not available", async () => {
	const log = captureLog();
	app = createApp({ db: connection.db, logger: log.logger });
	expect(log.text()).toContain(
		"Telegram is not configured: phone confirmation and password reset in Telegram are not available",
	);

	for (let attempt = 0; attempt < 2; attempt += 1) {
		const response = await requestCode("phone");
		expect(response.status).toBe(503);
		expect(response.body).toEqual({
			error: { message: "Confirmation of this contact is not available" },
		});
	}
});

describe("when Telegram does not accept the message", () => {
	const notSent = {
		error: { message: "The code could not be sent, try again later" },
	};

	test("the response is 502 and the log has the cause without the code and the token", async () => {
		let code = "";
		const refusing = await startTelegramServer((message) => {
			code = telegramCode(message);
			const description = `Forbidden: ${code} for bot${botToken}`;
			return { error_code: 403, description };
		});
		const log = captureLog();
		app = createApp({
			db: connection.db,
			logger: log.logger,
			telegramBot: refusing.bot,
		});
		await telegram.shareContact(administrator.phone);

		const response = await requestCode("phone");
		const repeated = await requestCode("phone");
		await refusing.close();

		expect(response.status).toBe(502);
		expect(response.body).toEqual(notSent);
		expect(repeated.status).toBe(429);
		expect(log.text()).toContain("403 Forbidden: [code] for bot[token]");
		expect(log.text()).not.toContain(code);
		expect(log.text()).not.toContain(botToken);
	});

	test("the response is 502 when Telegram is unreachable", async () => {
		await telegram.shareContact(administrator.phone);
		await telegram.close();
		const log = captureLog();
		app = createApp({
			db: connection.db,
			logger: log.logger,
			telegramBot: telegram.bot,
		});

		const response = await requestCode("phone");
		telegram = await startTelegramServer();

		expect(response.status).toBe(502);
		expect(response.body).toEqual(notSent);
		expect(log.text()).toContain("ECONNREFUSED");
		expect(log.text()).not.toContain(botToken);
	});
});

test("the bot leaves the remaining messages for the next start when it is stopped", async () => {
	let stopped: Promise<void> | undefined;
	const stopping = await startTelegramServer(() => {
		stopped ??= stop();
		return undefined;
	});
	void stopping.write(100, { text: "/start" });
	void stopping.write(200, { text: "/start" });
	const stop = startTelegramPolling({
		db: connection.db,
		logger: silentLogger,
		bot: stopping.bot,
	});

	await vi.waitUntil(() => stopped !== undefined);
	await stopped;
	await stopping.close();

	expect(stopping.messages.map(({ chat_id }) => chat_id)).toEqual([100]);
});

test("the bot keeps working after a failed request for new messages", async () => {
	await stopPolling();
	const log = captureLog();
	telegram.failNextPoll();
	stopPolling = startTelegramPolling({
		db: connection.db,
		logger: log.logger,
		bot: telegram.bot,
	});

	await telegram.shareContact(administrator.phone);

	expect((await requestCode("phone")).status).toBe(202);
	expect(log.text()).toContain("500 Internal");
	expect(log.text()).not.toContain(botToken);
	expect(log.text()).not.toContain(administrator.phone);
});
