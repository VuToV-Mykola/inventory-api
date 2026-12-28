import { setTimeout as delay } from "node:timers/promises";
import { eq, lt } from "drizzle-orm";
import type { Logger } from "pino";
import { z } from "zod";
import type { Database } from "../../shared/db/database.js";
import type {
	TelegramBot,
	TelegramUpdate,
} from "../../shared/telegram/telegram-bot.js";
import { createCodeRequestCounter } from "./code-request-limits.js";
import { longestResetRequestAgeMs, resetCodeText } from "./password-resets.js";
import { handledTelegramUpdates, telegramChats } from "./schema.js";
import { requestPhoneResetCode } from "./telegram-reset-requests.js";

const minuteMs = 60 * 1000;
const hourMs = 60 * minuteMs;
const resetWindowMinutes = 10;
// Удвічі довше, ніж Telegram зберігає повідомлення
const updateMemoryMs = 48 * hourMs;
const quietPeriodMs = 24 * hourMs;

// Бот відповідає лише в приватному чаті: код не має потрапити до групи
const messageSchema = z.object({
	from: z.object({ id: z.number() }),
	chat: z.object({ id: z.number(), type: z.literal("private") }),
	// Секунди, а не мілісекунди
	date: z.number(),
	text: z.string().optional(),
	contact: z
		.object({ phone_number: z.string(), user_id: z.number().optional() })
		.optional(),
	forward_origin: z.unknown().optional(),
});

const shareButton = {
	keyboard: [[{ text: "Share my phone number", request_contact: true }]],
	resize_keyboard: true,
};
const hideButton = { remove_keyboard: true };

export function findTelegramChat(db: Pick<Database, "select">, phone: string) {
	return db
		.select({ chatId: telegramChats.chatId })
		.from(telegramChats)
		.where(eq(telegramChats.phone, phone))
		.get()?.chatId;
}

// Приймає транзакцію: старий зв'язок має зникнути разом із появою нового
function linkTelegramChat(
	tx: Pick<Database, "insert" | "delete">,
	phone: string,
	chatId: number,
) {
	// Старий номер цього акаунта міг перейти до іншої людини
	tx.delete(telegramChats).where(eq(telegramChats.chatId, chatId)).run();
	tx.insert(telegramChats)
		.values({ phone, chatId })
		.onConflictDoUpdate({ target: telegramChats.phone, set: { chatId } })
		.run();
}

// Приймає транзакцію: запис про повідомлення має з'явитися разом із його наслідками.
// Повертає false, якщо повідомлення вже оброблено
function recordUpdate(
	tx: Pick<Database, "insert" | "delete">,
	botId: number,
	updateId: number,
) {
	const now = Date.now();
	tx.delete(handledTelegramUpdates)
		.where(lt(handledTelegramUpdates.handledAt, new Date(now - updateMemoryMs)))
		.run();
	const { changes } = tx
		.insert(handledTelegramUpdates)
		.values({ botId, updateId, handledAt: new Date(now) })
		.onConflictDoNothing()
		.run();
	return changes > 0;
}

function isResetCommand(text: string | undefined, botUsername: string) {
	const command = text?.trim().split(/\s/)[0]?.toLowerCase();
	// Telegram може додати до команди ім'я бота
	return (
		command === "/reset" || command === `/reset@${botUsername.toLowerCase()}`
	);
}

type ResetOutcome = ReturnType<typeof requestPhoneResetCode>;

function resetReply(outcome: ResetOutcome) {
	if (outcome.result === "issued") {
		return `${resetCodeText(outcome.code)} If you did not request it, tell an administrator.`;
	}
	// Однакова відповідь: бот не має показувати, хто працює в крамниці
	return outcome.result === "refused"
		? "A reset code cannot be sent to this chat. Ask an administrator for one."
		: "Too many requests. Send /reset again later.";
}

interface PollingDependencies {
	db: Database;
	logger: Logger;
	bot: TelegramBot;
}

function createUpdateHandler({ db, logger, bot }: PollingDependencies) {
	// Час, до якого власна картка в цьому чаті є запитом на код
	const resetWindows = new Map<number, number>();
	const countRequest = createCodeRequestCounter();

	function openResetWindow(chatId: number) {
		const now = Date.now();
		for (const [id, closesAt] of resetWindows) {
			if (closesAt <= now) resetWindows.delete(id);
		}
		resetWindows.set(chatId, now + resetWindowMinutes * minuteMs);
	}

	// logger.error зі стандартною помилкою показав би номер, код або текст відмови
	// Telegram, тому для скидання пароля записуємо лише категорію
	async function sendAboutReset(
		employeeId: number | undefined,
		...message: Parameters<TelegramBot["sendMessage"]>
	) {
		try {
			await bot.sendMessage(...message);
		} catch {
			logger.error(
				{ employeeId, way: "phone", reason: "sending failure" },
				"Password reset message was not sent",
			);
		}
	}

	function logOutcome(outcome: ResetOutcome) {
		const { employeeId } = outcome;
		if (outcome.result === "issued") {
			logger.info({ employeeId, way: "phone" }, "Reset code issued");
		} else {
			logger.warn(
				{ employeeId, way: "phone", reason: outcome.reason },
				"Reset code refused",
			);
		}
	}

	return async ({ update_id: updateId, message }: TelegramUpdate) => {
		const parsed = messageSchema.safeParse(message);
		if (!parsed.success) return;
		const { from, chat, contact, date, text } = parsed.data;
		const { forward_origin: forwarded } = parsed.data;

		// Після довгої зупинки сервера старий запит уже ніхто не чекає
		const isRecent = Date.now() - date * 1000 <= longestResetRequestAgeMs;
		const isReset = isResetCommand(text, bot.username);
		if (isReset && !isRecent) return;

		// Людина може надіслати й чужий контакт зі своєї телефонної книги.
		// У власному контакті user_id збігається з відправником.
		// Переслана картка могла застаріти: номер уже міг перейти до іншої людини
		const ownContact =
			contact?.user_id === from.id && forwarded === undefined
				? contact
				: undefined;
		const isRequest =
			ownContact !== undefined &&
			isRecent &&
			(resetWindows.get(chat.id) ?? 0) > Date.now();

		let countedKey: string | undefined;
		function handleOnce() {
			return db.transaction(
				(tx) => {
					if (!recordUpdate(tx, bot.id, updateId)) return "repeated";
					if (!ownContact) return "handled";

					// Telegram надсилає номер і з плюсом, і без нього
					const phone = `+${ownContact.phone_number.replace(/\D/g, "")}`;
					linkTelegramChat(tx, phone, chat.id);
					if (!isRequest) return "handled";
					return requestPhoneResetCode(tx, {
						phone,
						telegramUserId: from.id,
						countRequest: (key) => {
							const limit = countRequest(key);
							if (!limit) countedKey = key;
							return limit;
						},
					});
				},
				{ behavior: "immediate" },
			);
		}

		let outcome: ReturnType<typeof handleOnce>;
		try {
			outcome = handleOnce();
		} catch (error) {
			// Лічильник у пам'яті не скасовується разом із транзакцією
			if (countedKey !== undefined) countRequest.undo(countedKey);
			if (!isReset && !isRequest) throw error;
			logger.error(
				{ way: "phone", reason: "database failure" },
				"Password reset message was not handled",
			);
			return;
		}
		if (outcome === "repeated") return;

		// Надсилаємо поза транзакцією: вона синхронна, а відповідь Telegram може затриматися
		if (outcome !== "handled") {
			resetWindows.delete(chat.id);
			logOutcome(outcome);
			await sendAboutReset(
				outcome.employeeId,
				chat.id,
				resetReply(outcome),
				hideButton,
			);
		} else if (isReset) {
			openResetWindow(chat.id);
			await sendAboutReset(
				undefined,
				chat.id,
				`Share your phone number within ${resetWindowMinutes} minutes to receive a password reset code.`,
				shareButton,
			);
		} else if (ownContact) {
			await bot.sendMessage(
				chat.id,
				"Your phone number is linked. You can now request a confirmation code.",
				hideButton,
			);
		} else if (contact) {
			await bot.sendMessage(
				chat.id,
				"This is not your own phone number. Use the button below.",
				shareButton,
			);
		} else {
			await bot.sendMessage(
				chat.id,
				"Share your phone number to receive Inventory confirmation codes in this chat. Send /reset if you forgot your password.",
				shareButton,
			);
		}
	};
}

const firstRetryMs = 1000;
const longestRetryMs = 60_000;

// Повертає функцію, яка зупиняє опитування і чекає його кінця.
// Після неї базу можна закривати
export function startTelegramPolling({ db, logger, bot }: PollingDependencies) {
	const handleUpdate = createUpdateHandler({ db, logger, bot });
	const controller = new AbortController();
	const { signal } = controller;

	async function poll() {
		let offset: number | undefined;
		let lastUpdateAt = Date.now();
		let retryMs = firstRetryMs;
		while (!signal.aborted) {
			// Після тижня без повідомлень їхні номери починаються з випадкового числа.
			// Воно може бути меншим за offset, і тоді нові повідомлення не надходили б
			if (Date.now() - lastUpdateAt >= quietPeriodMs) offset = undefined;
			try {
				const updates = await bot.getUpdates(offset, signal);
				retryMs = firstRetryMs;
				if (updates.length > 0) lastUpdateAt = Date.now();
				for (const update of updates) {
					// Решту Telegram надішле знову після наступного запуску
					if (signal.aborted) return;
					try {
						await handleUpdate(update);
					} catch (error) {
						logger.error({ err: error }, "Telegram message was not handled");
					}
					// І після помилки: таке повідомлення не має повторюватися без кінця
					offset = update.update_id + 1;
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
