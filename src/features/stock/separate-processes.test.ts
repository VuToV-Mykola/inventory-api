import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createServerProcesses } from "../../shared/testing/server-processes.js";
import { startStockApp } from "../../shared/testing/stock-app.js";

let shop: Awaited<ReturnType<typeof startStockApp>>;
let processes: ReturnType<typeof createServerProcesses>;

beforeEach(async () => {
	shop = await startStockApp("separate-processes");
	processes = createServerProcesses(shop.db);
});

afterEach(async () => {
	await processes.stop();
	await shop.close();
});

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
	const servers = await Promise.all([processes.start(), processes.start()]);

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
