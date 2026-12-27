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
});
