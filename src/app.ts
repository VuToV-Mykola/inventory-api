import express from "express";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import { createHealthRouter } from "./features/health/health.router.js";
import type { Database } from "./shared/db/database.js";
import { createErrorHandler, notFoundHandler } from "./shared/http/errors.js";

interface AppDependencies {
	db: Database;
	logger: Logger;
}

export function createApp({ db, logger }: AppDependencies) {
	const app = express();

	app.use(pinoHttp({ logger }));
	app.use(createHealthRouter(db, logger));
	app.use(notFoundHandler);
	app.use(createErrorHandler(logger));

	return app;
}
