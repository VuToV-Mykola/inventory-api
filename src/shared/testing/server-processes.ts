import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Database } from "../db/database.js";

async function freePort() {
	const server = createServer().listen(0);
	await once(server, "listening");
	const { port } = server.address() as AddressInfo;
	server.close();
	await once(server, "close");
	return port;
}

// Справжні сервери в окремих процесах із базою тесту.
// В одному процесі транзакції й так виконуються по черзі.
// Блокування запису в базі перевіряють лише запити до різних процесів
export function createServerProcesses(db: Database) {
	const databasePath = resolve(db.$client.name);
	const processes: ChildProcess[] = [];

	async function start() {
		const port = await freePort();
		const child = spawn(
			process.execPath,
			["--import", "tsx", resolve("src/server.ts")],
			{
				// Сервер бачить лише ці змінні, тому справжніх SMTP і Telegram не використовує:
				// локальні налаштування лежать у корені проєкту, а він запускається в теці бази
				cwd: dirname(databasePath),
				env: {
					PORT: String(port),
					DATABASE_PATH: databasePath,
					LOG_LEVEL: "silent",
				},
				stdio: ["ignore", "ignore", "inherit"],
			},
		);
		processes.push(child);

		const url = `http://localhost:${port}`;
		while (child.exitCode === null) {
			const health = await fetch(`${url}/health`).catch(() => undefined);
			if (health?.ok) return url;
			await delay(50);
		}
		throw new Error("Server failed to start");
	}

	return {
		start,
		stop: async () => {
			for (const child of processes) {
				if (child.exitCode === null && child.kill()) await once(child, "exit");
			}
		},
	};
}
