import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { createTelegramBot } from "../telegram/telegram-bot.js";

interface SentMessage {
	chat_id: number;
	text: string;
	reply_markup?: {
		keyboard?: { request_contact?: boolean }[][];
		remove_keyboard?: boolean;
	};
}

interface Refusal {
	error_code: number;
	description: string;
}

const dayMs = 24 * 60 * 60 * 1000;
export const botToken = "123456:telegram-secret";

// Локальний HTTP-сервер замість Telegram. onMessage може відмовити в надсиланні
export async function startTelegramServer(
	onMessage: (message: SentMessage) => Refusal | undefined = () => undefined,
) {
	const messages: SentMessage[] = [];
	let updates: { update_id: number; message: object; receivedAt: number }[] =
		[];
	let nextUpdateId = 1;
	let failedPolls = 0;
	let waitingPoll: { res: ServerResponse; offset?: number } | undefined;
	let waitingReply: ((message: SentMessage) => void) | undefined;

	function send(res: ServerResponse, result: unknown) {
		res.setHeader("Content-Type", "application/json");
		res.end(JSON.stringify({ ok: true, result }));
	}

	function refuse(res: ServerResponse, refusal: Refusal) {
		res.statusCode = refusal.error_code;
		res.setHeader("Content-Type", "application/json");
		res.end(JSON.stringify({ ok: false, ...refusal }));
	}

	// offset опитування, яке вже чекає, діє і для повідомлень, що надійшли пізніше
	function answerWaitingPoll() {
		if (!waitingPoll) return;
		// Telegram зберігає повідомлення не довше ніж 24 години
		updates = updates.filter(
			({ receivedAt }) => receivedAt > Date.now() - dayMs,
		);
		const { res, offset = 0 } = waitingPoll;
		const visible = updates.filter(({ update_id }) => update_id >= offset);
		if (visible.length === 0) return;
		waitingPoll = undefined;
		send(res, visible);
	}

	const server = createServer(async (req, res) => {
		const chunks: Buffer[] = [];
		for await (const chunk of req) chunks.push(chunk);
		const body = JSON.parse(Buffer.concat(chunks).toString());

		if (req.url === `/bot${botToken}/getUpdates`) {
			if (failedPolls > 0) {
				failedPolls -= 1;
				refuse(res, { error_code: 500, description: "Internal" });
				return;
			}
			// Як у Telegram: offset підтверджує всі попередні повідомлення,
			// а без нього надходять усі непідтверджені
			const { offset = 0 } = body;
			updates = updates.filter(({ update_id }) => update_id >= offset);
			waitingPoll = { res, offset };
			answerWaitingPoll();
			return;
		}
		if (req.url === `/bot${botToken}/sendMessage`) {
			const refusal = onMessage(body);
			if (refusal) {
				refuse(res, refusal);
				return;
			}
			messages.push(body);
			send(res, {});
			waitingReply?.(body);
			waitingReply = undefined;
			return;
		}
		refuse(res, { error_code: 401, description: "Unauthorized" });
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const { port } = server.address() as AddressInfo;

	function receive(message: object, updateId: number) {
		updates.push({ update_id: updateId, message, receivedAt: Date.now() });
		nextUpdateId = Math.max(nextUpdateId, updateId + 1);
		answerWaitingPoll();
	}

	// Завершує поточне опитування без повідомлень, щоб одразу почалося наступне
	function endPoll() {
		if (waitingPoll) send(waitingPoll.res, []);
		waitingPoll = undefined;
	}

	// Повертає відповідь бота на повідомлення людини з цим id
	async function write(
		userId: number,
		content: object,
		chat = {},
		updateId = nextUpdateId,
	) {
		const reply = new Promise<SentMessage>((resolve) => {
			waitingReply = resolve;
		});
		receive(
			{
				message_id: updateId,
				date: Math.floor(Date.now() / 1000),
				from: { id: userId, is_bot: false, first_name: "Test" },
				chat: { id: userId, type: "private", ...chat },
				...content,
			},
			updateId,
		);
		return reply;
	}

	return {
		messages,
		write,
		// Те, що надсилає кнопка бота: власний номер людини
		shareContact: (phone: string, userId = 100) =>
			write(userId, {
				contact: { phone_number: phone, first_name: "Test", user_id: userId },
			}),
		failNextPoll: () => {
			failedPolls += 1;
			// Поточний запит завершуємо, щоб наступний одразу отримав помилку
			endPoll();
		},
		endPoll,
		bot: createTelegramBot(
			{ token: botToken, username: "inventory_shop_bot" },
			`http://127.0.0.1:${port}`,
		),
		close: async () => {
			const closed = once(server, "close");
			server.close();
			server.closeAllConnections();
			await closed;
		},
	};
}

export function telegramCode(message: SentMessage | undefined) {
	const code = message?.text.match(/code is (\d{6})\./)?.[1];
	if (!code) throw new Error("The message has no code");
	return code;
}

export function telegramResetCode(message: SentMessage | undefined) {
	const code = message?.text.match(/reset code is (\S+)\. /)?.[1];
	if (!code) throw new Error("The message has no reset code");
	return code;
}
