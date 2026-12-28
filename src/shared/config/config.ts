import { z } from "zod";
import type { SmtpConfig } from "../email/email-sender.js";
import type { ImapConfig } from "../email/mailbox.js";
import type { TelegramConfig } from "../telegram/telegram-bot.js";

const smtpServer = ["SMTP_HOST", "SMTP_PORT", "SMTP_FROM"] as const;
const smtpCredentials = ["SMTP_USER", "SMTP_PASSWORD"] as const;
const imapVariables = [
	"IMAP_HOST",
	"IMAP_PORT",
	"IMAP_USER",
	"IMAP_PASSWORD",
] as const;
const telegramVariables = [
	"TELEGRAM_BOT_TOKEN",
	"TELEGRAM_BOT_USERNAME",
] as const;

const variablesSchema = z.object({
	// min(1) відхиляє і порожній PORT: coerce перетворює "" на 0
	PORT: z.coerce.number().int().min(1).max(65535).default(3000),
	DATABASE_PATH: z.string().min(1).default("./data/inventory.db"),
	LOG_LEVEL: z
		.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
		.default("info"),
	// Не z.coerce.boolean(): він перетворює рядок "false" на true
	COOKIE_SECURE: z
		.enum(["true", "false"])
		.default("true")
		.transform((value) => value === "true"),
	// Не z.coerce.number(): він перетворює "" на 0
	TRUST_PROXY: z
		.string()
		.regex(/^\d+$/, "Must be a whole number, 0 or greater")
		.default("0")
		.transform(Number),
	SMTP_HOST: z.string().min(1).optional(),
	SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
	SMTP_FROM: z.email("Must be a valid email address").optional(),
	SMTP_USER: z.string().min(1).optional(),
	SMTP_PASSWORD: z.string().min(1).optional(),
	IMAP_HOST: z.string().min(1).optional(),
	IMAP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
	IMAP_USER: z.string().min(1).optional(),
	IMAP_PASSWORD: z.string().min(1).optional(),
	TELEGRAM_BOT_TOKEN: z
		.string()
		.regex(
			/^\d+:[A-Za-z0-9_-]+$/,
			"Must be the token from BotFather: digits, a colon and a key",
		)
		.optional(),
	TELEGRAM_BOT_USERNAME: z
		.string()
		.regex(/^\w{5,32}$/, "Must be the username of the bot without @")
		.optional(),
});

type Variables = z.output<typeof variablesSchema>;

// Часткове налаштування майже напевно помилка, тому зупиняє запуск
const envSchema = variablesSchema.superRefine((env, context) => {
	const isSet = (name: keyof Variables) => env[name] !== undefined;
	const requireAll = (names: readonly (keyof Variables)[], message: string) => {
		for (const name of names) {
			if (!isSet(name)) {
				context.addIssue({ code: "custom", path: [name], message });
			}
		}
	};

	// Код, запитаний листом, надсилає SMTP, тому IMAP без нього не працює
	if ([...smtpServer, ...smtpCredentials, ...imapVariables].some(isSet)) {
		requireAll(smtpServer, "Required when any SMTP or IMAP variable is set");
	}
	if (imapVariables.some(isSet)) {
		requireAll(imapVariables, "Required when any IMAP variable is set");
	}
	if (smtpCredentials.some(isSet)) {
		requireAll(
			smtpCredentials,
			"SMTP_USER and SMTP_PASSWORD must be set together",
		);
	}
	if (telegramVariables.some(isSet)) {
		requireAll(
			telegramVariables,
			"TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME must be set together",
		);
	}
});

function smtpConfig(env: Variables): SmtpConfig | undefined {
	const { SMTP_HOST: host, SMTP_PORT: port, SMTP_FROM: from } = env;
	const { SMTP_USER: user, SMTP_PASSWORD: password } = env;
	// envSchema вже гарантує, що задано всю групу або нічого з неї
	if (!host || !port || !from) return undefined;
	return {
		host,
		port,
		from,
		credentials: user && password ? { user, password } : undefined,
	};
}

function imapConfig(env: Variables): ImapConfig | undefined {
	const { IMAP_HOST: host, IMAP_PORT: port } = env;
	const { IMAP_USER: user, IMAP_PASSWORD: password } = env;
	if (!host || !port || !user || !password) return undefined;
	return { host, port, user, password };
}

function telegramConfig(env: Variables): TelegramConfig | undefined {
	const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_BOT_USERNAME: username } = env;
	return token && username ? { token, username } : undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv) {
	const result = envSchema.safeParse(env);

	if (!result.success) {
		throw new Error(
			`Invalid environment variables:\n${z.prettifyError(result.error)}`,
		);
	}

	return {
		port: result.data.PORT,
		databasePath: result.data.DATABASE_PATH,
		logLevel: result.data.LOG_LEVEL,
		cookieSecure: result.data.COOKIE_SECURE,
		trustProxy: result.data.TRUST_PROXY,
		smtp: smtpConfig(result.data),
		imap: imapConfig(result.data),
		telegram: telegramConfig(result.data),
	};
}
