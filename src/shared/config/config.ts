import { z } from "zod";

const envSchema = z.object({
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
});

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
	};
}
