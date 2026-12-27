import { STATUS_CODES } from "node:http";
import type { ErrorRequestHandler, RequestHandler } from "express";
import type { Logger } from "pino";
import type { ZodError } from "zod";

export class HttpError extends Error {
	constructor(
		readonly status: number,
		message: string,
		readonly fields?: Record<string, string>,
	) {
		super(message);
	}
}

export function invalidRequest(error: ZodError) {
	return new HttpError(
		400,
		"Invalid request",
		Object.fromEntries(
			error.issues
				// Порожній шлях означає, що саме тіло не є об'єктом
				.filter((issue) => issue.path.length > 0)
				.map((issue) => [issue.path.join("."), issue.message]),
		),
	);
}

export const notFoundHandler: RequestHandler = (_req, res) => {
	res.status(404).json({ error: { message: "Not found" } });
};

// Express і його парсери позначають помилки запиту полем status від 400 до 499
function clientErrorStatus(error: unknown) {
	if (!(error instanceof Error) || !("status" in error)) return undefined;
	const { status } = error;
	return typeof status === "number" && status >= 400 && status < 500
		? status
		: undefined;
}

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
	// Express упізнає обробник помилок саме за чотирма параметрами
	return (error, _req, res, next) => {
		if (error instanceof HttpError && !res.headersSent) {
			const { status, message, fields } = error;
			res.status(status).json({ error: { message, fields } });
			return;
		}
		const clientStatus = clientErrorStatus(error);
		if (clientStatus !== undefined && !res.headersSent) {
			// Не логуємо: помилка парсера JSON містить тіло запиту, а в ньому пароль
			res.status(clientStatus).json({
				error: { message: STATUS_CODES[clientStatus] ?? "Bad Request" },
			});
			return;
		}
		logger.error({ err: error }, "Unhandled request error");
		if (res.headersSent) {
			// Відповідь уже почалася: Express сам розірве з'єднання
			next(error);
			return;
		}
		res.status(500).json({ error: { message: "Internal server error" } });
	};
}
