import express from "express";
import type { Logger, SerializedRequest } from "pino";
import { pinoHttp } from "pino-http";
import {
	createAuthRouter,
	createLoginRouter,
	createPasswordRouter,
} from "./features/auth/auth.router.js";
import { createContactsRouter } from "./features/auth/contacts.router.js";
import { createPasswordResetRouter } from "./features/auth/password-reset.router.js";
import { requireSession } from "./features/auth/session-check.js";
import { createDocumentationRouter } from "./features/documentation/documentation.router.js";
import { createEmployeesRouter } from "./features/employees/employees.router.js";
import { createHealthRouter } from "./features/health/health.router.js";
import { createStockRouter } from "./features/stock/stock.router.js";
import type { Database } from "./shared/db/database.js";
import type { SendEmail } from "./shared/email/email-sender.js";
import { createErrorHandler, notFoundHandler } from "./shared/http/errors.js";
import type { TelegramBot } from "./shared/telegram/telegram-bot.js";

// Токен сесії є і в запиті, і у відповіді на вхід
const secretHeaders = [
	"req.headers.cookie",
	"req.headers.authorization",
	'res.headers["set-cookie"]',
];

// Код в адресі не дає доступу, але ще діє, тому з адрес скидання пароля
// лишаємо в лозі тільки відому частину
function hideResetCode(req: SerializedRequest) {
	const path = /\/auth\/password-reset(\/confirm)?/i.exec(req.url)?.[0];
	if (path) {
		req.url = path;
		req.query = {};
	}
	return req;
}

interface AppDependencies {
	db: Database;
	logger: Logger;
	cookieSecure?: boolean;
	trustProxy?: number;
	// Немає, якщо SMTP не налаштовано
	sendEmail?: SendEmail | undefined;
	// Немає, якщо Telegram не налаштовано
	telegramBot?: TelegramBot | undefined;
}

export function createApp({
	db,
	logger,
	cookieSecure = true,
	trustProxy = 0,
	sendEmail,
	telegramBot,
}: AppDependencies) {
	if (!sendEmail) {
		logger.warn("SMTP is not configured: email confirmation is not available");
	}
	if (!telegramBot) {
		logger.warn(
			"Telegram is not configured: phone confirmation and password reset in Telegram are not available",
		);
	}

	const app = express();
	// Кількість проксі, а не true: інакше клієнт сам обирав би свою адресу
	app.set("trust proxy", trustProxy);

	app.use(
		pinoHttp({
			logger,
			redact: secretHeaders,
			serializers: { req: hideResetCode },
		}),
	);
	app.use(createHealthRouter(db, logger));
	app.use(createLoginRouter({ db, logger, cookieSecure }));
	app.use(createPasswordResetRouter({ db, logger }));

	// Усе, що підключено нижче, потребує сесії, навіть невідомі адреси
	app.use(requireSession(db));
	app.use(createAuthRouter({ db, cookieSecure }));
	app.use(createContactsRouter({ db, logger, sendEmail, telegramBot }));
	app.use(createPasswordRouter({ db, logger }));
	app.use(createEmployeesRouter({ db, logger }));
	app.use(createStockRouter(db));
	app.use(createDocumentationRouter());
	app.use(notFoundHandler);
	app.use(createErrorHandler(logger));

	return app;
}
