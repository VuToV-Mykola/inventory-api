import request from "supertest";
import type { createApp } from "../../app.js";
import { startTelegramPolling } from "../../features/auth/telegram-chats.js";
import type { Database } from "../db/database.js";
import { emailCode, startMailServer } from "./mail-server.js";
import { startTelegramServer, telegramCode } from "./telegram-server.js";
import { silentLogger } from "./test-app.js";

type App = ReturnType<typeof createApp>;

// Локальні поштовий сервер і Telegram, через які тести підтверджують контакти
export async function startContactServices(db: Database) {
	const mail = await startMailServer();
	const telegram = await startTelegramServer();
	const stopPolling = startTelegramPolling({
		db,
		logger: silentLogger,
		bot: telegram.bot,
	});

	async function post(app: App, cookie: string, path: string, body = {}) {
		const response = await request(app)
			.post(`/auth/contacts/${path}`)
			.set("Cookie", cookie)
			.send(body);
		if (!response.ok) {
			throw new Error(`${path}: ${response.status} ${response.text}`);
		}
	}

	async function requestEmailCode(app: App, cookie: string) {
		await post(app, cookie, "email/code");
		return emailCode(mail.emails.at(-1));
	}

	async function requestPhoneCode(app: App, cookie: string) {
		const me = await request(app).get("/auth/me").set("Cookie", cookie);
		await telegram.shareContact(me.body.phone, me.body.id);
		await post(app, cookie, "phone/code");
		return telegramCode(telegram.messages.at(-1));
	}

	async function confirmEmail(app: App, cookie: string) {
		const code = await requestEmailCode(app, cookie);
		await post(app, cookie, "email/confirm", { code });
	}

	async function confirmPhone(app: App, cookie: string) {
		const code = await requestPhoneCode(app, cookie);
		await post(app, cookie, "phone/confirm", { code });
	}

	return {
		// Для createApp
		senders: { sendEmail: mail.sendEmail, telegramBot: telegram.bot },
		emails: mail.emails,
		requestCode: { email: requestEmailCode, phone: requestPhoneCode },
		confirmEmail,
		confirmPhone,
		confirmContacts: async (app: App, cookie: string) => {
			await confirmEmail(app, cookie);
			await confirmPhone(app, cookie);
		},
		close: async () => {
			await stopPolling();
			await telegram.close();
			await mail.close();
		},
	};
}
