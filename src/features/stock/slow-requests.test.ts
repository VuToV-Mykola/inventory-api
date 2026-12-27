import { randomUUID } from "node:crypto";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, test } from "vitest";
import { startStockApp } from "../../shared/testing/stock-app.js";

let shop: Awaited<ReturnType<typeof startStockApp>>;
let managerCookie: string;

const managerId = 2;

beforeEach(async () => {
	shop = await startStockApp("slow-requests");
	managerCookie = await shop.registerConfirmed("maria", "manager");
	await shop.post("/products", managerCookie, { name: "Цукор", unit: "piece" });
});

afterEach(() => shop.close());

// Працівника деактивують, коли сесію вже перевірено, а тіло запиту ще надходить
async function deactivateWhileSending(
	method: string,
	path: string,
	body: string,
) {
	const server = createServer(shop.app);
	await new Promise<void>((resolve) => server.listen(0, resolve));

	try {
		return await new Promise<{ status: number | undefined; body: unknown }>(
			(resolve, reject) => {
				const sent = request(
					{
						port: (server.address() as AddressInfo).port,
						method,
						path,
						headers: {
							Cookie: managerCookie,
							"Content-Type": "application/json",
							"Content-Length": Buffer.byteLength(body),
							"Idempotency-Key": randomUUID(),
						},
					},
					async (response) => {
						let text = "";
						for await (const chunk of response) text += chunk;
						resolve({ status: response.statusCode, body: JSON.parse(text) });
					},
				);
				sent.on("error", reject);
				// Застосунок отримує запит першим і до цього обробника вже чекає на тіло
				server.once("request", () => {
					shop.setDeactivatedAt(managerId, new Date());
					sent.end(body.slice(1));
				});
				sent.write(body.slice(0, 1));
			},
		);
	} finally {
		await new Promise((resolve) => server.close(resolve));
	}
}

test.each([
	["POST", "/products", "{}"],
	["PATCH", "/products/1", "{}"],
	["PATCH", "/products/abc", '{"name":"Мед"}'],
	["POST", "/products/1/receipts", "{}"],
	["POST", "/products/abc/issues", '{"quantity":1}'],
])(
	"an employee deactivated while the body arrives receives 401 first: %s %s %s",
	async (method, path, body) => {
		const response = await deactivateWhileSending(method, path, body);

		expect(response).toEqual({
			status: 401,
			body: { error: { message: "Unauthorized" } },
		});
	},
);
