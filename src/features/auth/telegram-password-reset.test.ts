import { setTimeout as delay } from "node:timers/promises";
import argon2 from "argon2";
import { pino } from "pino";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import { startStockApp } from "../../shared/testing/stock-app.js";
import {
	botToken,
	startTelegramServer,
	telegramCode,
	telegramResetCode,
} from "../../shared/testing/telegram-server.js";
import { password } from "../../shared/testing/test-app.js";
import { employees } from "../employees/schema.js";
import { handledTelegramUpdates } from "./schema.js";
import { startTelegramPolling } from "./telegram-chats.js";

const newPassword = "a brand new passphrase";
const phone = "+380501112233";
const petroId = 2;
// Акаунти Telegram: того, хто підтвердив номер, і сторонньої людини
const petroAccount = 100;
const strangerAccount = 200;
const tooLateMessage = "Too many requests. Send /reset again later.";
const neutralMessage =
	"A reset code cannot be sent to this chat. Ask an administrator for one.";

let shop: Awaited<ReturnType<typeof startStockApp>>;
let telegram: Awaited<ReturnType<typeof startTelegramServer>>;
let app: ReturnType<typeof createApp>;
let stopPolling: () => Promise<void>;
let petroCookie: string;
let log: string;
let refusesMessages: boolean;

function startPolling() {
	stopPolling = startTelegramPolling({
		db: shop.db,
		logger: pino({ level: "trace" }, { write: (line) => (log += line) }),
		bot: telegram.bot,
	});
}

beforeEach(async () => {
	log = "";
	refusesMessages = false;
	setTime("10:00:00");
	shop = await startStockApp("telegram-password-reset");
	telegram = await startTelegramServer(({ text }) =>
		refusesMessages
			? { error_code: 403, description: `Forbidden: ${text} ${phone}` }
			: undefined,
	);
	app = createApp({
		db: shop.db,
		logger: pino({ level: "silent" }),
		telegramBot: telegram.bot,
	});
	startPolling();
	petroCookie = await shop.register("petro", "worker");
});

afterEach(async () => {
	await stopPolling();
	await telegram.close();
	await shop.close();
});

// Підміняємо лише Date: таймери потрібні справжньому HTTP-з'єднанню
function setTime(time: string, day = "2026-03-01") {
	vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T${time}Z`) });
}

// Не vi.waitFor: він пересуває підмінений час
async function waitForLog(text: string) {
	while (!log.includes(text)) await delay(10);
}

function contacts(action: "code" | "confirm", body = {}) {
	return request(app)
		.post(`/auth/contacts/phone/${action}`)
		.set("Cookie", petroCookie)
		.send(body);
}

async function receiveConfirmationCode(account = petroAccount) {
	await telegram.shareContact(phone, account);
	expect((await contacts("code")).status).toBe(202);
	expect(telegram.messages.at(-1)?.chat_id).toBe(account);
	return telegramCode(telegram.messages.at(-1));
}

async function confirmPhone(account = petroAccount) {
	const code = await receiveConfirmationCode(account);
	expect((await contacts("confirm", { code })).status).toBe(200);
}

const sendReset = (account = petroAccount, content = {}) =>
	telegram.write(account, { text: "/reset", ...content });

async function requestReset(account = petroAccount, number = phone) {
	await sendReset(account);
	return telegram.shareContact(number, account);
}

async function receiveResetCode(account = petroAccount) {
	const message = await requestReset(account);
	expect(message.chat_id).toBe(account);
	return telegramResetCode(message);
}

async function resetStatus(code: string) {
	const response = await request(app)
		.post("/auth/password-reset/confirm")
		.set("Authorization", `Bearer ${code}`)
		.send({ newPassword });
	return response.status;
}

async function signInStatus(secret: string) {
	const response = await request(app)
		.post("/auth/login")
		.send({ login: "petro", password: secret });
	return response.status;
}

async function currentEmployee() {
	return request(app).get("/auth/me").set("Cookie", petroCookie);
}

async function administer(method: "post" | "patch", path: string, body = {}) {
	const response = await request(app)
		[method](`/employees/${petroId}${path}`)
		.set("Cookie", shop.administratorCookie)
		.send(body);
	expect(response.ok).toBe(true);
	return response;
}

test("an employee with only a confirmed phone number sets a new password with a code from Telegram", async () => {
	await confirmPhone();
	expect((await currentEmployee()).body).toMatchObject({
		emailConfirmed: false,
		phoneConfirmed: true,
	});

	const prompt = await sendReset();
	expect(prompt.text).toContain("10 minutes");
	expect(prompt.reply_markup?.keyboard?.[0]?.[0]?.request_contact).toBe(true);
	const message = await telegram.shareContact(phone);

	expect(message.chat_id).toBe(petroAccount);
	expect(message.text).toMatch(
		/^Your Inventory password reset code is ([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}\. It expires in 15 minutes\./,
	);
	expect(message.reply_markup?.remove_keyboard).toBe(true);
	const code = telegramResetCode(message);
	expect(await resetStatus(code)).toBe(204);
	expect((await currentEmployee()).status).toBe(401);
	expect(await signInStatus(password)).toBe(401);
	expect(await signInStatus(newPassword)).toBe(200);
	expect(await resetStatus(code)).toBe(401);
});

async function expectNeutralAnswer(account = petroAccount, number = phone) {
	const message = await requestReset(account, number);
	expect(message).toMatchObject({ chat_id: account, text: neutralMessage });
}

// Чат, у якому бот нічого не відповів, перевіряємо після наступної відповіді іншому
async function expectNoAnswer(send: () => unknown) {
	const count = telegram.messages.length;
	void send();
	await telegram.write(999, { text: "/start" });
	expect(telegram.messages.slice(count).map((sent) => sent.chat_id)).toEqual([
		999,
	]);
}

describe("the Telegram account of a confirmed number", () => {
	test("is the one that received the code, not the one that shared the number later", async () => {
		const code = await receiveConfirmationCode();
		await telegram.shareContact(phone, strangerAccount);
		expect((await contacts("confirm", { code })).status).toBe(200);

		await expectNeutralAnswer(strangerAccount);
		expect(await resetStatus(await receiveResetCode())).toBe(204);
	});

	test("does not change when another account shares the number", async () => {
		await confirmPhone();
		expect((await contacts("code")).status).toBe(409);

		await telegram.shareContact(phone, strangerAccount);

		await expectNeutralAnswer(strangerAccount);
		expect(await resetStatus(await receiveResetCode())).toBe(204);
	});

	test("changes with a repeated confirmation", async () => {
		await confirmPhone();
		setTime("10:01:00");

		const code = await receiveConfirmationCode(strangerAccount);
		expect((await currentEmployee()).body.phoneConfirmed).toBe(true);
		const confirmed = await contacts("confirm", { code });

		expect(confirmed.status).toBe(200);
		expect(confirmed.body.phoneConfirmed).toBe(true);
		expect((await contacts("code")).status).toBe(409);
		await expectNeutralAnswer(petroAccount);
		expect(await resetStatus(await receiveResetCode(strangerAccount))).toBe(
			204,
		);
	});

	test("stays when a repeated confirmation fails", async () => {
		await confirmPhone();
		setTime("10:01:00");
		const code = await receiveConfirmationCode(strangerAccount);
		const wrongCode = code === "000000" ? "000001" : "000000";
		expect((await contacts("confirm", { code: wrongCode })).status).toBe(400);

		expect((await currentEmployee()).body.phoneConfirmed).toBe(true);
		expect(await resetStatus(await receiveResetCode())).toBe(204);
	});

	test("is learned when a number confirmed before this feature is confirmed again", async () => {
		await confirmPhone();
		// Так виглядає запис після міграції
		shop.db.update(employees).set({ telegramUserId: null }).run();
		await expectNeutralAnswer();
		setTime("10:01:00");
		petroCookie = await shop.signIn("petro");

		await confirmPhone();

		expect(await resetStatus(await receiveResetCode())).toBe(204);
	});

	test("is forgotten when the number changes, even when the old one returns", async () => {
		await confirmPhone();
		await administer("patch", "/contacts", { phone: "+380509998877" });
		await administer("patch", "/contacts", { phone });

		expect((await currentEmployee()).body.phoneConfirmed).toBe(false);
		await expectNeutralAnswer();
	});
});

describe("a request", () => {
	beforeEach(() => confirmPhone());

	test("is accepted with the username of the bot in the command", async () => {
		await telegram.write(petroAccount, { text: "/reset@Inventory_Shop_Bot" });

		telegramResetCode(await telegram.shareContact(phone));
	});

	test("needs /reset: without it the number is only linked", async () => {
		const message = await telegram.shareContact(phone);

		expect(message.text).toContain("Your phone number is linked");
		expect((await contacts("code")).status).toBe(409);
	});

	test("must come within 10 minutes", async () => {
		await sendReset();
		setTime("10:10:00");
		expect((await telegram.shareContact(phone)).text).toContain("is linked");

		await sendReset();
		setTime("10:19:59");
		telegramResetCode(await telegram.shareContact(phone));
	});

	test("closes the window, also when it is refused", async () => {
		await requestReset(petroAccount, "+380630000000");

		expect((await telegram.shareContact(phone)).text).toContain("is linked");
	});

	test("belongs to one chat", async () => {
		await sendReset(strangerAccount);

		expect((await telegram.shareContact(phone)).text).toContain("is linked");
	});

	test("ignores someone else's and forwarded cards and waits for the own one", async () => {
		await sendReset();
		const contact = { phone_number: phone, user_id: petroAccount };
		for (const content of [
			{ contact: { ...contact, user_id: strangerAccount } },
			{ contact, forward_origin: { type: "user" } },
		]) {
			const reply = await telegram.write(petroAccount, content);
			expect(reply.text).toContain("not your own phone number");
		}

		telegramResetCode(await telegram.shareContact(phone));
	});

	test("in a group is ignored", async () => {
		const group = { id: -5, type: "group" };
		const contact = { phone_number: phone, user_id: petroAccount };

		await expectNoAnswer(() => {
			void telegram.write(petroAccount, { text: "/reset" }, group);
			void telegram.write(petroAccount, { contact }, group);
		});
	});

	test("does not work when a message is older than 15 minutes", async () => {
		const secondsAgo = (seconds: number) => ({
			date: Math.floor(Date.now() / 1000) - seconds,
		});
		const contact = { phone_number: phone, user_id: petroAccount };
		await expectNoAnswer(() => sendReset(petroAccount, secondsAgo(901)));

		await sendReset(petroAccount, secondsAgo(900));
		const old = await telegram.write(petroAccount, {
			contact,
			...secondsAgo(901),
		});
		expect(old.text).toContain("is linked");
		const recent = { contact, ...secondsAgo(900) };
		telegramResetCode(await telegram.write(petroAccount, recent));
	});

	test("works for every role", async () => {
		await administer("patch", "", { role: "administrator" });

		expect(await resetStatus(await receiveResetCode())).toBe(204);
	});

	test("receives a neutral answer for an unknown number", async () => {
		await expectNeutralAnswer(strangerAccount, "+380630000000");
	});

	test("receives a neutral answer for a deactivated employee", async () => {
		await administer("post", "/deactivate");

		await expectNeutralAnswer();
	});
});

test("an employee without confirmed contacts works, but receives the neutral answer", async () => {
	const products = await request(app)
		.get("/products")
		.set("Cookie", petroCookie);
	expect(products.status).toBe(200);

	await expectNeutralAnswer();
});

describe("a code from Telegram", () => {
	let code: string;

	beforeEach(async () => {
		await confirmPhone();
		code = await receiveResetCode();
		setTime("10:01:00");
	});

	const confirmWithAnotherAccount = () => confirmPhone(strangerAccount);
	const changePhone = () =>
		administer("patch", "/contacts", { phone: "+380509998877" });

	test("is replaced by the next one, but a code from an administrator stays", async () => {
		const issued = await administer("post", "/password-reset");
		const next = await receiveResetCode();

		expect(await resetStatus(code)).toBe(401);
		// Недійсний новий пароль не використовує код, але показує, що він діє
		const response = await request(app)
			.post("/auth/password-reset/confirm")
			.set("Authorization", `Bearer ${issued.body.code}`)
			.send({ newPassword: "" });
		expect(response.status).toBe(400);
		expect(await resetStatus(next)).toBe(204);
		expect(await resetStatus(issued.body.code)).toBe(401);
	});

	test.each<[string, () => unknown]>([
		["a changed number", changePhone],
		["a confirmation with another account", confirmWithAnotherAccount],
	])("is withdrawn by %s", async (_name, change) => {
		await change();

		expect(await resetStatus(code)).toBe(401);
		expect(await signInStatus(password)).toBe(200);
	});

	test.each<[string, () => unknown]>([
		["a changed number", changePhone],
		["a confirmation with another account", confirmWithAnotherAccount],
		["a newer code", () => receiveResetCode()],
	])(
		"is refused when it is withdrawn while the password is being hashed: %s",
		async (_name, change) => {
			const hash = argon2.hash;
			vi.spyOn(argon2, "hash").mockImplementationOnce(async (...args) => {
				await change();
				return hash(...args);
			});

			expect(await resetStatus(code)).toBe(401);
			expect(await signInStatus(password)).toBe(200);
		},
	);

	test("stays when another account only shares the number or receives a confirmation code", async () => {
		await receiveConfirmationCode(strangerAccount);

		expect(await resetStatus(code)).toBe(204);
	});
});

describe("the limit", () => {
	beforeEach(() => confirmPhone());

	test("is 1 attempt per minute and 5 per hour", async () => {
		telegramResetCode(await requestReset());
		setTime("10:00:59");
		expect((await requestReset()).text).toBe(tooLateMessage);
		for (const minute of ["01", "02", "03", "04"]) {
			setTime(`10:${minute}:00`);
			telegramResetCode(await requestReset());
		}

		// Не за секунду до кінця години: ця відмова теж витрачає хвилинний ліміт
		setTime("10:58:00");
		expect((await requestReset()).text).toBe(tooLateMessage);
		setTime("11:00:00");
		telegramResetCode(await requestReset());
	});

	test("does not withdraw the code that was already sent", async () => {
		const code = await receiveResetCode();
		expect((await requestReset()).text).toBe(tooLateMessage);

		expect(await resetStatus(code)).toBe(204);
	});

	test("does not count refused requests", async () => {
		await expectNeutralAnswer(strangerAccount);
		await expectNeutralAnswer(strangerAccount);

		telegramResetCode(await requestReset());
	});

	test("counts an attempt that Telegram refused, and the next one replaces the code", async () => {
		await sendReset();
		refusesMessages = true;
		void telegram.shareContact(phone);
		await waitForLog("sending failure");
		refusesMessages = false;

		expect((await requestReset()).text).toBe(tooLateMessage);
		setTime("10:01:00");
		expect(await resetStatus(await receiveResetCode())).toBe(204);
	});
});

describe("updates", () => {
	const contact = { phone_number: phone, user_id: petroAccount };

	async function restart() {
		await stopPolling();
		startPolling();
	}

	beforeEach(() => confirmPhone());

	test("a repeated message creates no second code, also after a restart and almost 48 hours", async () => {
		await telegram.write(petroAccount, { text: "/reset" }, {}, 1000);
		const message = await telegram.write(petroAccount, { contact }, {}, 1001);
		const code = telegramResetCode(message);
		await restart();
		await sendReset();

		await expectNoAnswer(() =>
			telegram.write(petroAccount, { contact }, {}, 1001),
		);
		expect(await resetStatus(code)).toBe(204);

		setTime("09:59:59", "2026-03-03");
		await restart();
		await expectNoAnswer(() =>
			telegram.write(petroAccount, { contact }, {}, 1001),
		);
	});

	test("the id is kept separately for each bot", async () => {
		await telegram.write(petroAccount, { text: "/reset" }, {}, 1000);
		shop.db.update(handledTelegramUpdates).set({ botId: 5 }).run();
		await restart();

		await telegram.write(petroAccount, { text: "/reset" }, {}, 1000);
	});

	test("ids older than 48 hours are deleted", async () => {
		await telegram.write(petroAccount, { text: "/start" }, {}, 1000);
		setTime("10:00:01", "2026-03-03");
		await telegram.write(petroAccount, { text: "/start" }, {}, 1001);

		const kept = shop.db.select().from(handledTelegramUpdates).all();
		expect(kept.map(({ updateId }) => updateId)).toEqual([1001]);
	});

	test("a message with a smaller id is handled after 24 hours without messages", async () => {
		await telegram.write(petroAccount, { text: "/start" }, {}, 1000);
		setTime("10:00:00", "2026-03-02");
		const reply = telegram.write(petroAccount, { text: "/reset" }, {}, 5);
		telegram.endPoll();

		expect((await reply).text).toContain("10 minutes");
		telegramResetCode(await telegram.shareContact(phone));
	});

	test("a message whose handling fails is not repeated, and the next request works", async () => {
		await sendReset();
		shop.db.$client.exec(
			"CREATE TRIGGER fail BEFORE INSERT ON reset_codes BEGIN SELECT RAISE(ABORT, 'failure'); END",
		);
		await expectNoAnswer(() =>
			telegram.write(petroAccount, { contact }, {}, 1000),
		);
		shop.db.$client.exec("DROP TRIGGER fail");

		expect(log).toContain('"reason":"database failure"');
		expect(log.match(/database failure/g)).toHaveLength(1);
		const recorded = shop.db.select().from(handledTelegramUpdates).all();
		expect(recorded.map(({ updateId }) => updateId)).not.toContain(1000);
		// Спроба без коду не рахується, тому хвилинний ліміт не заважає
		expect(await resetStatus(await receiveResetCode())).toBe(204);
	});
});

test("the log has the issued code and categories, but no codes, contacts, token and errors of Telegram", async () => {
	await confirmPhone();
	const code = await receiveResetCode();
	await requestReset();
	await expectNeutralAnswer(strangerAccount);
	await expectNeutralAnswer(strangerAccount, "+380630000000");
	setTime("10:01:00");
	await sendReset();
	refusesMessages = true;
	void telegram.shareContact(phone);
	await waitForLog("sending failure");
	shop.db.$client.exec(
		"CREATE TRIGGER fail BEFORE INSERT ON handled_telegram_updates BEGIN SELECT RAISE(ABORT, 'failure'); END",
	);
	void sendReset();
	await waitForLog("database failure");

	const known = '"employeeId":2,"way":"phone"';
	expect(log).toContain(`${known},"msg":"Reset code issued"`);
	for (const reason of ["minute limit", "another Telegram account"]) {
		expect(log).toContain(
			`${known},"reason":"${reason}","msg":"Reset code refused"`,
		);
	}
	expect(log).toContain(
		'"way":"phone","reason":"unknown phone number","msg":"Reset code refused"',
	);
	expect(log).toContain(
		`${known},"reason":"sending failure","msg":"Password reset message was not sent"`,
	);
	for (const secret of [
		code,
		code.replaceAll("-", ""),
		"380501112233",
		"380630000000",
		botToken,
		"Forbidden",
		"reset code is",
	]) {
		expect(log).not.toContain(secret);
	}
});
