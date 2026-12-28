import argon2 from "argon2";
import { pino } from "pino";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import type { SendEmail } from "../../shared/email/email-sender.js";
import {
	createControlledPause,
	createFakeMailbox,
} from "../../shared/testing/fake-mailbox.js";
import {
	emailCode,
	emailResetCode,
	startMailServer,
} from "../../shared/testing/mail-server.js";
import { startStockApp } from "../../shared/testing/stock-app.js";
import { password, silentLogger } from "../../shared/testing/test-app.js";
import { startResetRequestsByEmail } from "./reset-requests-by-email.js";

const petro = "petro@example.com";
const petroId = 2;
const newPassword = "a brand new passphrase";
const start = Date.parse("2026-03-01T10:00:00Z");
const minute = 60_000;

let shop: Awaited<ReturnType<typeof startStockApp>>;
let app: ReturnType<typeof createApp>;
let mail: Awaited<ReturnType<typeof startMailServer>>;
let inbox: ReturnType<typeof createFakeMailbox>;
let clock: ReturnType<typeof createControlledPause>;
let stop: () => Promise<void>;
let log: string;
let petroCookie: string;
let onEmail: (text: string) => unknown;

// Підміняємо лише Date: таймери потрібні справжньому HTTP-з'єднанню
function setTime(time: number) {
	vi.useFakeTimers({ toFake: ["Date"], now: time });
}

beforeEach(async () => {
	setTime(start);
	log = "";
	onEmail = () => {};
	shop = await startStockApp("password-reset-by-email");
	mail = await startMailServer(({ text }) => onEmail(text));
	app = createApp({
		db: shop.db,
		logger: silentLogger,
		sendEmail: mail.sendEmail,
	});
	petroCookie = await shop.register("petro", "worker");
	inbox = createFakeMailbox();
	await startChecks();
});

afterEach(async () => {
	await stop();
	await mail.close();
	await shop.close();
});

// Повертається після першої перевірки
async function startChecks(sendEmail: SendEmail = mail.sendEmail) {
	clock = createControlledPause();
	stop = startResetRequestsByEmail({
		db: shop.db,
		logger: pino({ level: "trace" }, { write: (line) => (log += line) }),
		sendEmail,
		mailbox: inbox.mailbox,
		ownAddresses: ["shop@example.com", "Sender@Example.com", undefined],
		pause: clock.pause,
	});
	await clock.paused();
}

async function restart(sendEmail?: SendEmail) {
	await stop();
	await startChecks(sendEmail);
}

async function confirmEmail(cookie: string) {
	const post = (action: string) =>
		request(app).post(`/auth/contacts/email/${action}`).set("Cookie", cookie);
	expect((await post("code")).status).toBe(202);
	const code = emailCode(mail.emails.at(-1));
	expect((await post("confirm").send({ code })).status).toBe(200);
	mail.emails.length = 0;
}

async function ask(email: Parameters<typeof inbox.receive>[0] = {}) {
	inbox.receive({ from: petro, ...email });
	await clock.next();
}

function confirmReset(code: string) {
	return request(app)
		.post("/auth/password-reset/confirm")
		.set("Authorization", `Bearer ${code}`)
		.send({ newPassword });
}

function signIn(secret: string) {
	return request(app)
		.post("/auth/login")
		.send({ login: "petro", password: secret });
}

function asAdministrator(method: "post" | "patch", path: string, body = {}) {
	return request(app)
		[method](`/employees/${petroId}${path}`)
		.set("Cookie", shop.administratorCookie)
		.send(body);
}

const lastCode = () => emailResetCode(mail.emails.at(-1));

test("an employee with only a confirmed email address resets the password", async () => {
	await confirmEmail(petroCookie);

	await ask();

	expect(mail.emails).toHaveLength(1);
	expect(mail.emails[0]?.to).toEqual([petro]);
	const code = lastCode();
	expect((await confirmReset(code)).status).toBe(204);
	const me = await request(app).get("/auth/me").set("Cookie", petroCookie);
	expect(me.status).toBe(401);
	expect((await signIn(password)).status).toBe(401);
	const signedIn = await signIn(newPassword);
	expect(signedIn.status).toBe(200);
	expect(signedIn.body).toMatchObject({
		emailConfirmed: true,
		phoneConfirmed: false,
	});
	expect((await confirmReset(code)).status).toBe(401);
});

test("an employee without confirmed contacts works, but receives no code", async () => {
	const products = await request(app)
		.get("/products")
		.set("Cookie", petroCookie);
	expect(products.status).toBe(200);

	await ask();

	expect(mail.emails).toEqual([]);
	expect(log).toContain('"reason":"unconfirmed address"');

	// Лист, на який уже відмовлено, не обробляється знову
	await confirmEmail(petroCookie);
	await clock.next();
	expect(mail.emails).toEqual([]);
});

test.each(["administrator", "manager"])(
	"a code is available for a %s",
	async (role) => {
		await confirmEmail(await shop.register("maria", role));

		await ask({ from: "maria@example.com" });

		expect(mail.emails[0]?.to).toEqual(["maria@example.com"]);
	},
);

describe("a request", () => {
	beforeEach(() => confirmEmail(petroCookie));

	test.each(["reset", "  Reset \r\n", "RESET"])(
		"is an email with the subject %j",
		async (subject) => {
			await ask({ subject });

			expect(mail.emails).toHaveLength(1);
		},
	);

	test("is not an email with another subject", async () => {
		for (const subject of ["", "Re: RESET", "RESET my password", "RESETS"]) {
			await ask({ subject });
			expect(mail.emails, subject).toEqual([]);
		}
	});

	test("finds the employee without regard to letter case and ignores Reply-To", async () => {
		await ask({
			from: " Petro@Example.COM ",
			headers: [["reply-to", "stranger@example.com"]],
		});

		expect(mail.emails.map(({ to }) => to)).toEqual([[petro]]);
	});

	test.each<[string, string[]]>([
		["an unknown sender", ["stranger@example.com"]],
		["no sender", []],
		["an empty sender", [""]],
		["two senders", [petro, "olena@example.com"]],
		["the sender address of the shop", ["shop@example.com"]],
		["another address of the shop", ["sender@example.com"]],
		["a delivery system", ["MAILER-DAEMON@example.com"]],
		["a postmaster", ["postmaster@example.com"]],
	])("from %s receives nothing", async (_name, from) => {
		// Навіть якщо така адреса є в записі працівника
		const [address] = from;
		if (from.length === 1 && address && address !== "stranger@example.com") {
			const email = address.toLowerCase();
			expect(
				(await asAdministrator("patch", "/contacts", { email })).status,
			).toBe(200);
			// Попередній код підтвердження надіслано менше хвилини тому
			setTime(start + minute);
			await confirmEmail(petroCookie);
		}

		await ask({ from });

		expect(mail.emails).toEqual([]);
		expect(log).toContain("Reset code refused");
	});

	test("from a deactivated employee receives nothing", async () => {
		await asAdministrator("post", "/deactivate");

		await ask();

		expect(mail.emails).toEqual([]);
		expect(log).toContain('"reason":"deactivated employee"');
	});

	test("is not an automatic email", async () => {
		const automaticHeaders: [string, string][] = [
			["auto-submitted", "auto-replied"],
			["auto-submitted", "auto-generated; type=x"],
			["auto-submitted", "nobody"],
			["precedence", "bulk"],
			["precedence", "List"],
			["precedence", "junk"],
			["list-id", "<news.example.com>"],
			["list-unsubscribe", "<https://example.com>"],
			["return-path", "<>"],
			["content-type", "Multipart/Report; report-type=delivery-status"],
			["x-autoreply", "yes"],
			["x-autorespond", ""],
			["x-failed-recipients", "a@example.com"],
		];
		for (const header of automaticHeaders) {
			log = "";
			await ask({ headers: [header] });
			expect(mail.emails, header.join()).toEqual([]);
			expect(log, header.join()).toContain('"reason":"automatic email"');
		}
	});

	test("may have the same headers with ordinary values", async () => {
		await ask({
			headers: [
				["auto-submitted", "No (typed by hand)"],
				["precedence", "normal"],
				["return-path", "<petro@example.com>"],
				["content-type", "multipart/alternative; boundary=report"],
			],
		});

		expect(mail.emails).toHaveLength(1);
	});

	test("does not replace or extend a valid email code, or count", async () => {
		await ask();
		const code = lastCode();
		for (const minutes of [2, 5, 8, 11, 14]) {
			setTime(start + minutes * minute);
			await ask();
		}
		expect(mail.emails).toHaveLength(1);
		expect(log).toContain('"reason":"valid code"');

		setTime(start + 15 * minute);
		expect((await confirmReset(code)).status).toBe(401);
		// Ліміт чотирьох спроб, що лишилися, не витрачено
		for (const minutes of [15, 30, 45]) {
			setTime(start + minutes * minute);
			await ask();
		}
		expect(mail.emails).toHaveLength(4);
		expect((await confirmReset(lastCode())).status).toBe(204);
	});

	test("does not touch a code from an administrator", async () => {
		const issued = await asAdministrator("post", "/password-reset");

		await ask();

		expect(mail.emails).toHaveLength(1);
		expect((await confirmReset(issued.body.code)).status).toBe(204);
		expect((await confirmReset(lastCode())).status).toBe(401);
	});
});

describe("a changed email address withdraws the code", () => {
	const change = () =>
		asAdministrator("patch", "/contacts", { email: "new@example.com" });

	beforeEach(async () => {
		await confirmEmail(petroCookie);
		await ask();
	});

	test("before the reset", async () => {
		expect((await change()).status).toBe(200);

		expect((await confirmReset(lastCode())).status).toBe(401);
	});

	test("while the new password is being hashed", async () => {
		const hash = argon2.hash;
		vi.spyOn(argon2, "hash").mockImplementationOnce(async (...args) => {
			expect((await change()).status).toBe(200);
			return hash(...args);
		});

		expect((await confirmReset(lastCode())).status).toBe(401);
		expect((await signIn(password)).status).toBe(200);
	});
});

describe("the mailbox", () => {
	beforeEach(() => confirmEmail(petroCookie));

	test("is checked every 30 seconds, one check at a time", async () => {
		await clock.next();
		await clock.next();

		expect(clock.pauses).toEqual([30_000, 30_000, 30_000]);
		expect(inbox.mostOpen()).toBe(1);
		expect(inbox.openCount()).toBe(0);
	});

	test("begins at its end at the first start", async () => {
		await stop();
		inbox = createFakeMailbox({ user: "other@example.com" });
		inbox.receive({ from: petro });
		await startChecks();
		await clock.next();
		expect(mail.emails).toEqual([]);

		await ask();
		expect(mail.emails).toHaveLength(1);
	});

	test("begins at its end when the server numbers the emails again", async () => {
		await ask({ from: "stranger@example.com" });
		inbox.renumber();
		inbox.receive({ from: petro });
		await clock.next();
		expect(mail.emails).toEqual([]);

		await ask();
		expect(mail.emails).toHaveLength(1);
	});

	test("has its own position for each user and server", async () => {
		const first = inbox;
		await ask({ subject: "Hello" });
		await stop();
		inbox = createFakeMailbox({ host: "imap.example.org" });
		await startChecks();
		await ask();
		expect(mail.emails).toHaveLength(1);

		// Позиція першої скриньки лишилася, тому новий лист у ній оброблено
		await stop();
		inbox = first;
		setTime(start + 15 * minute);
		inbox.receive({ from: petro });
		await startChecks();
		expect(mail.emails).toHaveLength(2);
	});

	test("after a stop handles only emails of the last 15 minutes", async () => {
		await stop();
		const now = start + 60 * minute;
		setTime(now);
		inbox.receive({ from: petro, receivedAt: new Date(now - 15 * minute - 1) });
		inbox.receive({ from: petro, receivedAt: undefined });
		await startChecks();
		expect(mail.emails).toEqual([]);
		expect(log).toContain('"reason":"old email"');

		await stop();
		inbox.receive({ from: petro, receivedAt: new Date(now - 15 * minute) });
		await startChecks();
		expect(mail.emails).toHaveLength(1);
	});

	test("handles emails in the order of UIDs", async () => {
		await confirmEmail(await shop.register("maria", "worker"));
		inbox.receive({ from: petro });
		inbox.receive({ from: "maria@example.com" });
		inbox.receive({ from: petro });
		await clock.next();

		expect(mail.emails.map(({ to }) => to)).toEqual([
			[petro],
			["maria@example.com"],
		]);
	});

	test("never creates two codes for one email, also after a restart", async () => {
		await ask();
		expect((await confirmReset(lastCode())).status).toBe(204);
		setTime(start + 2 * minute);

		await clock.next();
		await restart();

		expect(mail.emails).toHaveLength(1);
	});

	test("never creates two codes when two servers read one email", async () => {
		let second: Promise<void> | undefined;
		const pause = createControlledPause();
		// Другий сервер обробляє лист, коли перший його вже читає
		inbox.whileReading(() => {
			inbox.whileReading(() => {});
			const stopSecond = startResetRequestsByEmail({
				db: shop.db,
				logger: silentLogger,
				sendEmail: mail.sendEmail,
				mailbox: inbox.mailbox,
				ownAddresses: [],
				pause: pause.pause,
			});
			second = pause.paused().then(stopSecond);
			return second;
		});
		await ask();
		await second;

		expect(mail.emails).toHaveLength(1);
		// Другу спробу не відхилено через чинний код: її зовсім не було
		expect(log).not.toContain("Reset code refused");
	});

	test("handles an email again after a failure before the commit", async () => {
		shop.db.$client.exec(
			"CREATE TRIGGER fail BEFORE INSERT ON reset_codes BEGIN SELECT RAISE(ABORT, 'failure for petro@example.com'); END",
		);
		await ask();
		expect(mail.emails).toEqual([]);
		expect(log).toContain('"reason":"unexpected failure"');
		expect(log).not.toContain(petro);

		// Спроба без коду не рахується, тому хвилинний ліміт не заважає
		shop.db.$client.exec("DROP TRIGGER fail");
		await clock.next();
		expect(mail.emails).toHaveLength(1);
	});

	test("does not create a new code after a stop between the commit and the sending", async () => {
		await restart(async () => {
			throw new Error("The process stopped");
		});
		await ask();

		await restart();
		await ask();

		expect(mail.emails).toEqual([]);
	});

	test("is checked less often after errors, and the API works", async () => {
		inbox.failNextChecks(3);
		inbox.receive({ from: petro });
		for (let check = 0; check < 3; check += 1) await clock.next();
		expect(clock.pauses).toEqual([30_000, 60_000, 60_000, 60_000]);
		expect((await request(app).get("/health")).status).toBe(200);
		expect(log).toContain(
			'"reason":"mailbox not available","errorCode":"ECONNREFUSED","msg":"Mailbox was not checked"',
		);

		await clock.next();
		expect(mail.emails).toHaveLength(1);
		expect(clock.pauses.at(-1)).toBe(30_000);
	});

	test("leaves the remaining emails for the next start when the server stops", async () => {
		await confirmEmail(await shop.register("maria", "worker"));
		inbox.receive({ from: petro });
		inbox.receive({ from: "maria@example.com" });
		await new Promise<void>((resolve) => {
			onEmail = () => {
				onEmail = () => {};
				void stop().then(resolve);
			};
			void clock.next();
		});
		expect(mail.emails.map(({ to }) => to)).toEqual([[petro]]);
		expect(inbox.openCount()).toBe(0);

		await startChecks();
		expect(mail.emails.map(({ to }) => to)).toEqual([
			[petro],
			["maria@example.com"],
		]);
	});
});

describe("sending", () => {
	beforeEach(() => confirmEmail(petroCookie));

	test("that was not accepted withdraws the code, and a new email works", async () => {
		let refused = "";
		onEmail = (text) => {
			onEmail = () => {};
			refused = text;
			throw new Error("Mailbox petro@example.com is full");
		};
		await ask();
		const [code = ""] = refused.match(/\w{4}(-\w{4}){3}/) ?? [];
		expect(code).not.toBe("");
		expect((await confirmReset(code)).status).toBe(401);
		// API не надсилає повторно саме
		setTime(start + minute);
		await clock.next();
		expect(mail.emails).toEqual([]);

		await ask();
		expect((await confirmReset(lastCode())).status).toBe(204);
		expect(log).toContain('"reason":"not accepted"');
	});

	test("that was not accepted keeps a newer code", async () => {
		let arrive = () => {};
		let answer = () => {};
		const arrived = new Promise<void>((resolve) => {
			arrive = resolve;
		});
		const answered = new Promise<void>((resolve) => {
			answer = resolve;
		});
		const refusing = await startMailServer(async () => {
			arrive();
			await answered;
			throw new Error("Refused");
		});
		await restart(refusing.sendEmail);
		inbox.receive({ from: petro });
		const checked = clock.next();
		await arrived;
		// Поки сервер думає, строк коду минає, і лист іншому серверу створює новий
		setTime(start + 15 * minute);
		const second = createFakeMailbox({ user: "second@example.com" });
		const pause = createControlledPause();
		const stopSecond = startResetRequestsByEmail({
			db: shop.db,
			logger: silentLogger,
			sendEmail: mail.sendEmail,
			mailbox: second.mailbox,
			ownAddresses: [],
			pause: pause.pause,
		});
		await pause.paused();
		second.receive({ from: petro });
		await pause.next();
		await stopSecond();

		answer();
		await checked;
		await refusing.close();

		expect((await confirmReset(lastCode())).status).toBe(204);
	});

	test("with an unknown result keeps the code", async () => {
		let sent = "";
		await restart(async ({ text }) => {
			sent = text;
			throw new Error("Timeout");
		});
		await ask();

		const [code = ""] = sent.match(/\w{4}(-\w{4}){3}/) ?? [];
		expect((await confirmReset(code)).status).toBe(204);
		expect(log).toContain('"reason":"unknown result"');
	});

	test("is limited to 1 attempt per minute and 5 per hour, also when it fails", async () => {
		onEmail = () => {
			throw new Error("Refused");
		};
		const attempts = () => log.split('"msg":"Reset code issued"').length - 1;
		await ask();
		setTime(start + minute - 1);
		await ask();
		expect(attempts()).toBe(1);
		expect(log).toContain('"reason":"minute limit"');

		for (const minutes of [1, 2, 3, 4]) {
			setTime(start + minutes * minute);
			await ask();
		}
		expect(attempts()).toBe(5);
		setTime(start + 59 * minute);
		await ask();
		expect(attempts()).toBe(5);
		expect(log).toContain('"reason":"hour limit"');

		setTime(start + 60 * minute);
		await ask();
		expect(attempts()).toBe(6);
	});

	test("does not use the limit of confirmation codes", async () => {
		const change = await asAdministrator("patch", "/contacts", {
			email: "new@example.com",
		});
		expect(change.status).toBe(200);
		setTime(start + minute);
		await confirmEmail(petroCookie);

		await ask({ from: "new@example.com" });

		expect(mail.emails).toHaveLength(1);
	});
});

test.each([
	["SMTP", undefined],
	["IMAP", async () => {}],
] as const)(
	"the log warns at the start without %s",
	async (name, sendEmail) => {
		const stopNothing = startResetRequestsByEmail({
			db: shop.db,
			logger: pino({}, { write: (line) => (log += line) }),
			sendEmail,
			mailbox: undefined,
			ownAddresses: [],
		});
		await stopNothing();

		expect(log).toContain(
			`${name} is not configured: password reset by email is not available`,
		);
	},
);

test("the log has categories, but no codes and addresses", async () => {
	await confirmEmail(petroCookie);
	const codes: string[] = [];
	onEmail = (text) => {
		codes.push(...(text.match(/\w{4}(-\w{4}){3}/) ?? []).slice(0, 1));
		if (codes.length === 1) throw new Error(`Spam: ${text} for ${petro}`);
	};
	await ask({ from: "stranger@example.com" });
	await ask();
	setTime(start + minute);
	await ask();
	await ask();

	const about = `"employeeId":${petroId},"way":"email"`;
	expect(log).toContain(`${about},"msg":"Reset code issued"`);
	expect(log).toContain(
		`${about},"reason":"not accepted","msg":"Reset code was not sent"`,
	);
	expect(log).toContain(
		`${about},"reason":"valid code","msg":"Reset code refused"`,
	);
	expect(log).toContain(
		'"way":"email","reason":"unknown sender","msg":"Reset code refused"',
	);
	expect(codes).toHaveLength(2);
	for (const secret of [...codes, "@example.com", "Spam"]) {
		expect(log).not.toContain(secret);
	}
});
