import "dotenv/config";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { defineConfig } from "drizzle-kit";
import { loadConfig } from "./src/shared/config/config.js";

const { databasePath } = loadConfig(process.env);

// Міграції можуть запустити раніше за сервер, коли папки для бази ще немає
mkdirSync(dirname(databasePath), { recursive: true });

export default defineConfig({
	dialect: "sqlite",
	schema: "./src/shared/db/schema.ts",
	out: "./drizzle",
	dbCredentials: { url: databasePath },
});
