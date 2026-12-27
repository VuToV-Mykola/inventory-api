import { describe, expect, test } from "vitest";
import { loadConfig } from "./config.js";

describe("loadConfig", () => {
	test("uses defaults when no variables are set", () => {
		expect(loadConfig({})).toEqual({
			port: 3000,
			databasePath: "./data/inventory.db",
			logLevel: "info",
		});
	});

	test("reads values from the variables", () => {
		expect(
			loadConfig({
				PORT: "8080",
				DATABASE_PATH: "/tmp/shop.db",
				LOG_LEVEL: "debug",
			}),
		).toEqual({
			port: 8080,
			databasePath: "/tmp/shop.db",
			logLevel: "debug",
		});
	});

	test.each([
		["PORT", "abc"],
		["PORT", ""],
		["PORT", "70000"],
		["DATABASE_PATH", ""],
		["LOG_LEVEL", "loud"],
	])("rejects %s=%j and names the variable", (name, value) => {
		expect(() => loadConfig({ [name]: value })).toThrow(name);
	});
});
