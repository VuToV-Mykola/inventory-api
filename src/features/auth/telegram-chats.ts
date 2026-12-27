import { setTimeout as delay } from "node:timers/promises";
import { eq } from "drizzle-orm";
import type { Logger } from "pino";
import { z } from "zod";
import type { Database } from "../../shared/db/database.js";
import type { TelegramBot } from "../../shared/telegram/telegram-bot.js";
import { telegramChats } from "./schema.js";

// Бот відповідає лише в приватному чаті: код не має потрапити до групи
const messageSchema = z.object({
	from: z.object({ id: z.number() }),
	chat: z.object({ id: z.number(), type: z.literal("private") }),
	contact: z
		.object({ phone_number: z.string(), user_id: z.number().optional() })
		.optional(),
	forward_origin: z.unknown().optional(),
});

const shareButton = {
	keyboard: [[{ text: "Share my phone number", request_contact: true }]],
	resize_keyboard: true,
};

export function findTelegramChat(db: Pick<Database, "select">, phone: string) {
	return db
		.select({ chatId: telegramChats.chatId })
		.from(telegramChats)
		.where(eq(telegramChats.phone, phone))
		.get()?.chatId;
}

function linkTelegramChat(db: Database, phone: string, chatId: number) {
	db.transaction(
		(tx) => {
			// Старий номер цього акаунта міг перейти до іншої людини
			tx.delete(telegramChats).where(eq(telegramChats.chatId, chatId)).run();
			tx.insert(telegramChats)
				.values({ phone, chatId })
				.onConflictDoUpdate({ target: telegramChats.phone, set: { chatId } })
				.run();
		},
		{ behavior: "immediate" },
	);
}

async function handleMessage(db: Database, bot: TelegramBot, message: unknown) {
	const parsed = messageSchema.safeParse(message);
	if (!parsed.success) return;
	const { from, chat, contact, forward_origin: forwarded } = parsed.data;

	if (!contact) {
		await bot.sendMessage(
			chat.id,
			"Share your phone number to receive Inventory confirmation codes in this chat.",
			shareButton,
		);
		return;
	}
	// Людина може надіслати й чужий контакт зі своєї телефонної книги.
	// У власному контакті user_id збігається з відправником.
	// Переслана картка могла застаріти: номер уже міг перейти до іншої людини
	if (contact.user_id !== from.id || forwarded !== undefined) {
		await bot.sendMessage(
			chat.id,
			"This is not your own phone number. Use the button below.",
			shareButton,
		);
		return;
	}

	// Telegram надсилає номер і з плюсом, і без нього
	linkTelegramChat(db, `+${contact.phone_number.replace(/\D/g, "")}`, chat.id);
	await bot.sendMessage(
		chat.id,
		"Your phone number is linked. You can now request a confirmation code.",
		{ remove_keyboard: true },
	);
}

const firstRetryMs = 1000;
const longestRetryMs = 60_000;

// Повертає функцію, яка зупиняє опитування і чекає його кінця.
// Після неї базу можна закривати
export function startTelegramPolling({
	db,
	logger,
	bot,
}: {
	db: Database;
	logger: Logger;
	bot: TelegramBot;
}) {
	const controller = new AbortController();
	const { signal } = controller;

	async function poll() {
		let offset = 0;
		let retryMs = firstRetryMs;
		while (!signal.aborted) {
			try {
				const updates = await bot.getUpdates(offset, signal);
				retryMs = firstRetryMs;
				for (const update of updates) {
					// Решту Telegram надішле знову після наступного запуску
					if (signal.aborted) return;
					// До обробки: повідомлення з помилкою не має повторюватися без кінця
					offset = update.update_id + 1;
					try {
						await handleMessage(db, bot, update.message);
					} catch (error) {
						logger.error({ err: error }, "Telegram message was not handled");
					}
				}
			} catch (error) {
				if (signal.aborted) return;
				logger.warn({ err: error }, "Telegram messages were not received");
				// Помилка очікування означає лише зупинку
				await delay(retryMs, undefined, { signal }).catch(() => {});
				retryMs = Math.min(retryMs * 2, longestRetryMs);
			}
		}
	}

	const finished = poll();
	return async () => {
		controller.abort();
		await finished;
	};
}
