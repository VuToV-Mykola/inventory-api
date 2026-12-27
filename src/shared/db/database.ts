import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Sqlite from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema.js";

export function openDatabase(path: string) {
	// SQLite створює файл бази, але не папку для нього
	mkdirSync(dirname(path), { recursive: true });
	const client = new Sqlite(path);

	return {
		db: drizzle(client, { schema }),
		close: () => {
			client.close();
		},
	};
}

export type DatabaseConnection = ReturnType<typeof openDatabase>;
export type Database = DatabaseConnection["db"];
