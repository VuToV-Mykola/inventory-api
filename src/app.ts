import express from "express";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import {
	createAuthRouter,
	createLoginRouter,
} from "./features/auth/auth.router.js";
import { createContactsRouter } from "./features/auth/contacts.router.js";
import { requireSession } from "./features/auth/session-check.js";
import { createEmployeesRouter } from "./features/employees/employees.router.js";
import { createHealthRouter } from "./features/health/health.router.js";
import type { Database } from "./shared/db/database.js";
import type { SendEmail } from "./shared/email/email-sender.js";
import { createErrorHandler, notFoundHandler } from "./shared/http/errors.js";

// Токен сесії є і в запиті, і у відповіді на вхід
const secretHeaders = [
	"req.headers.cookie",
	"req.headers.authorization",
	'res.headers["set-cookie"]',
];

interface AppDependencies {
	db: Database;
	logger: Logger;
	cookieSecure?: boolean;
	trustProxy?: number;
	// Немає, якщо SMTP не налаштовано
	sendEmail?: SendEmail | undefined;
}

export function createApp({
	db,
	logger,
	cookieSecure = true,
	trustProxy = 0,
	sendEmail,
}: AppDependencies) {
	if (!sendEmail) {
		logger.warn("SMTP is not configured: email confirmation is not available");
	}

	const app = express();
	// Кількість проксі, а не true: інакше клієнт сам обирав би свою адресу
	app.set("trust proxy", trustProxy);

	app.use(pinoHttp({ logger, redact: secretHeaders }));
	app.use(createHealthRouter(db, logger));
	app.use(createLoginRouter({ db, logger, cookieSecure }));

	// Усе, що підключено нижче, потребує сесії, навіть невідомі адреси
	app.use(requireSession(db));
	app.use(createAuthRouter({ db, logger, cookieSecure }));
	app.use(createContactsRouter({ db, logger, sendEmail }));
	app.use(createEmployeesRouter(db));
	app.use(notFoundHandler);
	app.use(createErrorHandler(logger));

	return app;
}
