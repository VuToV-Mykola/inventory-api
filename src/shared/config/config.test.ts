import { describe, expect, test } from "vitest";
import { loadConfig } from "./config.js";

describe("loadConfig", () => {
	test("uses defaults when no variables are set", () => {
		expect(loadConfig({})).toEqual({
			port: 3000,
			databasePath: "./data/inventory.db",
			logLevel: "info",
			cookieSecure: true,
			trustProxy: 0,
		});
	});

	test("reads values from the variables", () => {
		expect(
			loadConfig({
				PORT: "8080",
				DATABASE_PATH: "/tmp/shop.db",
				LOG_LEVEL: "debug",
				COOKIE_SECURE: "false",
				TRUST_PROXY: "2",
			}),
		).toEqual({
			port: 8080,
			databasePath: "/tmp/shop.db",
			logLevel: "debug",
			cookieSecure: false,
			trustProxy: 2,
		});
	});

	test.each([
		["PORT", "abc"],
		["PORT", ""],
		["PORT", "70000"],
		["DATABASE_PATH", ""],
		["LOG_LEVEL", "loud"],
		["COOKIE_SECURE", ""],
		["COOKIE_SECURE", "no"],
		["TRUST_PROXY", ""],
		["TRUST_PROXY", "-1"],
		["TRUST_PROXY", "true"],
	])("rejects %s=%j and names the variable", (name, value) => {
		expect(() => loadConfig({ [name]: value })).toThrow(name);
	});

	describe("SMTP", () => {
		const server = {
			SMTP_HOST: "smtp.example.com",
			SMTP_PORT: "587",
			SMTP_FROM: "shop@example.com",
		};
		const credentials = { SMTP_USER: "shop", SMTP_PASSWORD: "smtp secret" };

		test("is off when no variables are set", () => {
			expect(loadConfig({}).smtp).toBeUndefined();
		});

		test("works without credentials", () => {
			expect(loadConfig(server).smtp).toEqual({
				host: "smtp.example.com",
				port: 587,
				from: "shop@example.com",
			});
		});

		test("reads credentials", () => {
			expect(loadConfig({ ...server, ...credentials }).smtp).toEqual({
				host: "smtp.example.com",
				port: 587,
				from: "shop@example.com",
				credentials: { user: "shop", password: "smtp secret" },
			});
		});

		test.each(["https://inventory.example.com/reset", "", "not an address"])(
			"ignores the removed PASSWORD_RESET_URL=%j",
			(PASSWORD_RESET_URL) => {
				expect(loadConfig({ PASSWORD_RESET_URL })).toEqual(loadConfig({}));
				expect(loadConfig({ ...server, PASSWORD_RESET_URL })).toEqual(
					loadConfig(server),
				);
			},
		);

		test.each(Object.keys({ ...server, ...credentials }))(
			"stops the startup and names the missing %s",
			(name) => {
				const env = { ...server, ...credentials, [name]: undefined };

				expect(() => loadConfig(env)).toThrow(name);
			},
		);

		test("names every missing variable when only credentials are set", () => {
			expect(() => loadConfig(credentials)).toThrow(
				/SMTP_HOST.*SMTP_PORT.*SMTP_FROM/s,
			);
		});

		test.each([
			["SMTP_HOST", ""],
			["SMTP_PORT", ""],
			["SMTP_PORT", "70000"],
			["SMTP_FROM", "shop"],
			["SMTP_USER", ""],
			["SMTP_PASSWORD", ""],
		])("rejects %s=%j and names the variable", (name, value) => {
			const env = { ...server, ...credentials, [name]: value };

			expect(() => loadConfig(env)).toThrow(name);
		});

		test("does not show the password in the error", () => {
			const env = { ...credentials, SMTP_PORT: "abc" };

			expect(() => loadConfig(env)).toThrow(
				expect.objectContaining({
					message: expect.not.stringContaining("smtp secret"),
				}),
			);
		});
	});

	describe("IMAP", () => {
		const smtp = {
			SMTP_HOST: "smtp.example.com",
			SMTP_PORT: "587",
			SMTP_FROM: "shop@example.com",
		};
		const imap = {
			IMAP_HOST: "imap.example.com",
			IMAP_PORT: "993",
			IMAP_USER: "shop@example.com",
			IMAP_PASSWORD: "imap secret",
		};

		test("is off when only SMTP is set", () => {
			expect(loadConfig(smtp).imap).toBeUndefined();
			expect(loadConfig(smtp).smtp).toBeDefined();
		});

		test("reads the mailbox", () => {
			expect(loadConfig({ ...smtp, ...imap }).imap).toEqual({
				host: "imap.example.com",
				port: 993,
				user: "shop@example.com",
				password: "imap secret",
			});
		});

		test.each(Object.keys({ ...smtp, ...imap }))(
			"stops the startup and names the missing %s",
			(name) => {
				const env = { ...smtp, ...imap, [name]: undefined };

				expect(() => loadConfig(env)).toThrow(name);
			},
		);

		test("needs the SMTP settings and names every missing variable", () => {
			expect(() => loadConfig(imap)).toThrow(
				/SMTP_HOST.*SMTP_PORT.*SMTP_FROM/s,
			);
			expect(() => loadConfig({ ...smtp, IMAP_HOST: "x" })).toThrow(
				/IMAP_PORT.*IMAP_USER.*IMAP_PASSWORD/s,
			);
		});

		test.each([
			["IMAP_HOST", ""],
			["IMAP_PORT", ""],
			["IMAP_PORT", "70000"],
			["IMAP_USER", ""],
			["IMAP_PASSWORD", ""],
		])("rejects %s=%j and names the variable", (name, value) => {
			const env = { ...smtp, ...imap, [name]: value };

			expect(() => loadConfig(env)).toThrow(name);
		});

		test("does not show the password in the error", () => {
			const env = { ...smtp, ...imap, IMAP_PORT: "abc" };

			expect(() => loadConfig(env)).toThrow(
				expect.objectContaining({
					message: expect.not.stringContaining("imap secret"),
				}),
			);
		});
	});

	describe("Telegram", () => {
		const bot = {
			TELEGRAM_BOT_TOKEN: "123456:telegram-secret",
			TELEGRAM_BOT_USERNAME: "inventory_shop_bot",
		};

		test("is off when no variables are set", () => {
			expect(loadConfig({}).telegram).toBeUndefined();
		});

		test("reads the bot", () => {
			expect(loadConfig(bot).telegram).toEqual({
				token: "123456:telegram-secret",
				username: "inventory_shop_bot",
			});
		});

		test.each(Object.keys(bot))(
			"stops the startup and names the missing %s",
			(name) => {
				expect(() => loadConfig({ ...bot, [name]: undefined })).toThrow(name);
			},
		);

		test.each([
			["TELEGRAM_BOT_TOKEN", ""],
			["TELEGRAM_BOT_TOKEN", "telegram-secret"],
			["TELEGRAM_BOT_TOKEN", "123456:telegram/secret"],
			["TELEGRAM_BOT_USERNAME", ""],
			["TELEGRAM_BOT_USERNAME", "@inventory_shop_bot"],
			["TELEGRAM_BOT_USERNAME", "https://t.me/inventory_shop_bot"],
		])("rejects %s=%j and names the variable", (name, value) => {
			expect(() => loadConfig({ ...bot, [name]: value })).toThrow(name);
		});

		test("does not show the token in the error", () => {
			const env = { ...bot, TELEGRAM_BOT_TOKEN: "123456:telegram secret" };

			expect(() => loadConfig(env)).toThrow(
				expect.objectContaining({
					message: expect.not.stringContaining("telegram secret"),
				}),
			);
		});
	});
});
