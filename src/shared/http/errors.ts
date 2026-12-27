import type { ErrorRequestHandler, RequestHandler } from "express";
import type { Logger } from "pino";

export const notFoundHandler: RequestHandler = (_req, res) => {
	res.status(404).json({ error: { message: "Not found" } });
};

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
	// Express упізнає обробник помилок саме за чотирма параметрами
	return (error, _req, res, next) => {
		logger.error({ err: error }, "Unhandled request error");
		if (res.headersSent) {
			// Відповідь уже почалася: Express сам розірве з'єднання
			next(error);
			return;
		}
		res.status(500).json({ error: { message: "Internal server error" } });
	};
}
