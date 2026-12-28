import "dotenv/config";
import { pino } from "pino";
import { createApp } from "./app.js";
import { startResetRequestsByEmail } from "./features/auth/reset-requests-by-email.js";
import { startTelegramPolling } from "./features/auth/telegram-chats.js";
import { loadConfig } from "./shared/config/config.js";
import { openDatabase } from "./shared/db/database.js";
import { createEmailSender } from "./shared/email/email-sender.js";
import { createImapMailbox } from "./shared/email/mailbox.js";
import { prepareGracefulClose } from "./shared/http/graceful-close.js";
import { createTelegramBot } from "./shared/telegram/telegram-bot.js";

const config = loadConfig(process.env);
const logger = pino({ level: config.logLevel });
const connection = openDatabase(config.databasePath);
const telegramBot = config.telegram && createTelegramBot(config.telegram);
const sendEmail = config.smtp && createEmailSender(config.smtp);
const app = createApp({
	db: connection.db,
	logger,
	cookieSecure: config.cookieSecure,
	trustProxy: config.trustProxy,
	sendEmail,
	telegramBot,
});
let stopPolling = async () => {};
let stopResetRequestsByEmail = async () => {};

// Express 5 передає сюди й помилку запуску, наприклад зайнятий порт
const server = app.listen(config.port, (error?: Error) => {
	if (error) {
		logger.fatal({ err: error }, "Server failed to start");
		connection.close();
		process.exitCode = 1;
		return;
	}
	logger.info({ port: config.port }, "Server started");
	if (telegramBot) {
		stopPolling = startTelegramPolling({
			db: connection.db,
			logger,
			bot: telegramBot,
		});
	}
	stopResetRequestsByEmail = startResetRequestsByEmail({
		db: connection.db,
		logger,
		sendEmail,
		mailbox: config.imap && createImapMailbox(config.imap),
		ownAddresses: [
			config.smtp?.from,
			config.smtp?.credentials?.user,
			config.imap?.user,
		],
	});
});

const closeServer = prepareGracefulClose(server);
let stopping = false;

function shutdown(signal: NodeJS.Signals) {
	// Ctrl+C під npm надсилає SIGINT двічі: повтор не має обірвати поточні запити
	if (stopping) return;
	stopping = true;

	logger.info({ signal }, "Server stopping");
	const pollingStopped = stopPolling();
	const mailboxStopped = stopResetRequestsByEmail();
	// Базу закриваємо лише після того, як завершаться поточні запити,
	// опитування Telegram і перевірка пошти
	closeServer(async () => {
		await pollingStopped;
		await mailboxStopped;
		connection.close();
		logger.info("Server stopped");
	});
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
