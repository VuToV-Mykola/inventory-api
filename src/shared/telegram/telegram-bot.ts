import { z } from "zod";

export interface TelegramConfig {
	token: string;
	username: string;
}

const updateSchema = z.object({
	update_id: z.number(),
	message: z.unknown().optional(),
});
export type TelegramUpdate = z.output<typeof updateSchema>;

// Зайвих полів не описуємо: Telegram додає нові, і вони не мають зупиняти бота
const responseSchema = z.union([
	z.object({ ok: z.literal(true), result: z.unknown() }),
	z.object({
		ok: z.literal(false),
		error_code: z.number(),
		description: z.string().default("no description"),
	}),
]);

// HTTP-запит працівника чекає, доки Telegram прийме повідомлення
const timeoutMs = 10_000;
// Стільки секунд Telegram тримає запит відкритим, якщо нових повідомлень немає
const pollSeconds = 30;

// Причина, чому запит не дійшов: сам fetch повідомляє лише "fetch failed"
function networkFailure(error: unknown) {
	if (!(error instanceof Error)) return String(error);
	const { cause } = error;
	if (!(cause instanceof Error)) return error.message;
	return "code" in cause ? `${cause.code}` : cause.message;
}

// apiUrl змінюють лише тести: справжній бот завжди працює з api.telegram.org
export function createTelegramBot(
	{ token, username }: TelegramConfig,
	apiUrl = "https://api.telegram.org",
) {
	async function call(method: string, body: object, signal: AbortSignal) {
		let response: z.output<typeof responseSchema>;
		try {
			const reply = await fetch(`${apiUrl}/bot${token}/${method}`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
				signal,
			});
			response = responseSchema.parse(await reply.json());
		} catch (error) {
			// Токен є в адресі запиту, тому його не має бути в тексті помилки.
			// Саму помилку не передаємо далі з тієї ж причини
			const reason = networkFailure(error).replaceAll(token, "[token]");
			throw new Error(`Telegram did not answer: ${reason}`);
		}
		if (!response.ok) {
			const { error_code: code, description } = response;
			throw new Error(
				`Telegram refused the request: ${code} ${description}`.replaceAll(
					token,
					"[token]",
				),
			);
		}
		return response.result;
	}

	return {
		// Перша частина токена. Сам токен не можна зберігати в базі
		id: Number(token.split(":")[0]),
		username,
		link: `https://t.me/${username}`,
		sendMessage: async (chatId: number, text: string, replyMarkup?: object) => {
			await call(
				"sendMessage",
				{ chat_id: chatId, text, reply_markup: replyMarkup },
				AbortSignal.timeout(timeoutMs),
			);
		},
		// Чекає нових повідомлень. offset підтверджує всі попередні,
		// а без нього надходять усі непідтверджені
		getUpdates: async (offset: number | undefined, stopped: AbortSignal) => {
			const result = await call(
				"getUpdates",
				{ offset, timeout: pollSeconds, allowed_updates: ["message"] },
				AbortSignal.any([
					stopped,
					AbortSignal.timeout(pollSeconds * 1000 + timeoutMs),
				]),
			);
			return z.array(updateSchema).parse(result);
		},
	};
}

export type TelegramBot = ReturnType<typeof createTelegramBot>;
