import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["src/**/*.test.ts"],
		// macOS створює на exFAT службові файли "._*", які не є тестами
		exclude: [...configDefaults.exclude, "**/._*"],
		globalSetup: "./vitest.global-setup.ts",
	},
});
