import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, expect, test } from "vitest";
import { startStockApp } from "../../shared/testing/stock-app.js";

let shop: Awaited<ReturnType<typeof startStockApp>>;
let processes: ChildProcess[];

beforeEach(async () => {
	shop = await startStockApp("separate-processes");
	processes = [];
});

afterEach(async () => {
	for (const child of processes) {
		if (child.exitCode === null && child.kill()) await once(child, "exit");
	}
	await shop.close();
});

async function freePort() {
	const server = createServer().listen(0);
	await once(server, "listening");
	const { port } = server.address() as AddressInfo;
	server.close();
	await once(server, "close");
	return port;
}

// Справжній сервер в окремому процесі з тією самою базою
async function startServer() {
	const databasePath = resolve(shop.db.$client.name);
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

// В одному процесі транзакції й так виконуються по черзі.
// Блокування запису в базі перевіряють лише запити до різних процесів
test("only one of two simultaneous issues to different servers succeeds", async () => {
	const cookie = await shop.register("petro", "worker");
	const products = Array.from({ length: 30 }, (_, index) => index + 1);
	for (const id of products) {
		await shop.post("/products", shop.administratorCookie, {
			name: `Товар ${id}`,
			unit: "piece",
		});
		await shop.post(`/products/${id}/receipts`, cookie, { quantity: 1 });
	}
	const servers = await Promise.all([startServer(), startServer()]);

	for (const id of products) {
		const responses = await Promise.all(
			servers.map((url) =>
				fetch(`${url}/products/${id}/issues`, {
					method: "POST",
					headers: {
						Cookie: cookie,
						"Content-Type": "application/json",
						"Idempotency-Key": randomUUID(),
					},
					body: JSON.stringify({ quantity: 1 }),
				}),
			),
		);

		expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
	}
}, 60_000);

// Що один адміністратор робить з іншим. Автор отримує refusal, якщо другий випередив
const deactivation = {
	method: "POST",
	path: (id: number) => `/employees/${id}/deactivate`,
	body: {},
	refusal: 401,
};
const roleChange = {
	method: "PATCH",
	path: (id: number) => `/employees/${id}`,
	body: { role: "manager" },
	refusal: 403,
};

test.each([
	["both deactivate", deactivation, deactivation],
	["both change the role", roleChange, roleChange],
	["one changes the role, the other deactivates", roleChange, deactivation],
])(
	"two administrators who act on each other on different servers leave one active: %s",
	async (_name, ...actions) => {
		const administratorIds = [1, 2] as const;
		await shop.register("petro", "administrator");
		const servers = await Promise.all([startServer(), startServer()]);

		for (let round = 0; round < 15; round += 1) {
			for (const id of administratorIds) {
				shop.setDeactivatedAt(id, null);
				shop.setRole(id, "administrator");
			}
			const cookies = [
				await shop.signIn("olena-koval"),
				await shop.signIn("petro"),
			];

			const responses = await Promise.all(
				actions.map(({ method, path, body }, index) =>
					fetch(`${servers[index]}${path(administratorIds[1 - index] ?? 0)}`, {
						method,
						headers: {
							Cookie: cookies[index] ?? "",
							"Content-Type": "application/json",
						},
						body: JSON.stringify(body),
					}),
				),
			);

			const statuses = responses.map(({ status }) => status);
			const winner = statuses.indexOf(200);
			// Того, хто запізнився, зупиняє дія переможця
			expect(statuses[1 - winner]).toBe(actions[winner]?.refusal);
			const list = await fetch(`${servers[0]}/employees`, {
				headers: { Cookie: cookies[winner] ?? "" },
			});
			const { employees } = (await list.json()) as {
				employees: { id: number; role: string; active: boolean }[];
			};
			expect(
				employees
					.filter(({ role, active }) => role === "administrator" && active)
					.map(({ id }) => id),
			).toEqual([administratorIds[winner]]);
		}
	},
	60_000,
);
