import "dotenv/config";
import { pino } from "pino";
import { createApp } from "./app.js";
import { loadConfig } from "./shared/config/config.js";
import { openDatabase } from "./shared/db/database.js";
import { createEmailSender } from "./shared/email/email-sender.js";
import { prepareGracefulClose } from "./shared/http/graceful-close.js";

const config = loadConfig(process.env);
const logger = pino({ level: config.logLevel });
const connection = openDatabase(config.databasePath);
const app = createApp({
	db: connection.db,
	logger,
	cookieSecure: config.cookieSecure,
	trustProxy: config.trustProxy,
	sendEmail: config.smtp && createEmailSender(config.smtp),
});

// Express 5 передає сюди й помилку запуску, наприклад зайнятий порт
const server = app.listen(config.port, (error?: Error) => {
	if (error) {
		logger.fatal({ err: error }, "Server failed to start");
		connection.close();
		process.exitCode = 1;
		return;
	}
	logger.info({ port: config.port }, "Server started");
});

const closeServer = prepareGracefulClose(server);
let stopping = false;

function shutdown(signal: NodeJS.Signals) {
	// Ctrl+C під npm надсилає SIGINT двічі: повтор не має обірвати поточні запити
	if (stopping) return;
	stopping = true;

	logger.info({ signal }, "Server stopping");
	// Базу закриваємо лише після того, як завершаться поточні запити
	closeServer(() => {
		connection.close();
		logger.info("Server stopped");
	});
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
