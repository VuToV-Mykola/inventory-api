import { afterEach, beforeEach, expect, test } from "vitest";
import { createServerProcesses } from "../../shared/testing/server-processes.js";
import { startStockApp } from "../../shared/testing/stock-app.js";

let shop: Awaited<ReturnType<typeof startStockApp>>;
let processes: ReturnType<typeof createServerProcesses>;

beforeEach(async () => {
	shop = await startStockApp("employees-separate-processes");
	processes = createServerProcesses(shop.db);
});

afterEach(async () => {
	await processes.stop();
	await shop.close();
});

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
		const servers = await Promise.all([processes.start(), processes.start()]);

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
