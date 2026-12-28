import { randomUUID } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { startStockApp } from "../../shared/testing/stock-app.js";
import { administrator } from "../../shared/testing/test-app.js";
import { sessions } from "./schema.js";
import { endAllSessions } from "./sessions.js";

let shop: Awaited<ReturnType<typeof startStockApp>>;

// Авторка запитів, доступ якої змінюється під час запиту
const mariaId = 2;
let mariaCookie: string;

// Товари з beforeEach: у другого є залишок
const sugar = 1;
const cups = 2;
const usedKey = randomUUID();
const receipt = { quantity: 5 };

beforeEach(async () => {
	shop = await startStockApp("access-during-request");
	mariaCookie = await shop.register("maria", "manager");
	await shop.post("/products", mariaCookie, { name: "Цукор", unit: "piece" });
	await shop.post("/products", mariaCookie, { name: "Чашка", unit: "piece" });
	const recording = await send("POST", `/products/${cups}/receipts`, receipt);
	expect(recording.status).toBe(201);
});

afterEach(() => shop.close());

const unauthorized = {
	status: 401,
	body: { error: { message: "Unauthorized" } },
};
const wrongRole = {
	status: 403,
	body: { error: { message: "Your role does not allow this action" } },
};

type Method = "POST" | "PATCH";

async function send(
	method: Method,
	path: string,
	body: object,
	key: string = usedKey,
) {
	const { status, body: responseBody } = await request(shop.app)
		[method === "POST" ? "post" : "patch"](path)
		.set("Cookie", mariaCookie)
		.set("Idempotency-Key", key)
		.send(body);
	return { status, body: responseBody };
}

// Зміна відбувається, коли сесію вже перевірено, а тіло запиту ще надходить
async function changeWhileSending(
	change: () => unknown,
	method: Method,
	path: string,
	body: string,
) {
	const server = createServer(shop.app);
	await new Promise<void>((resolve) => server.listen(0, resolve));

	try {
		return await new Promise<{ status: number | undefined; body: unknown }>(
			(resolve, reject) => {
				const sent = httpRequest(
					{
						port: (server.address() as AddressInfo).port,
						method,
						path,
						headers: {
							Cookie: mariaCookie,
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
				server.once("request", async () => {
					try {
						await change();
						sent.end(body.slice(1));
					} catch (error) {
						reject(error);
					}
				});
				sent.write(body.slice(0, 1));
			},
		);
	} finally {
		await new Promise((resolve) => server.close(resolve));
	}
}

async function changeMariaRole(role: string) {
	const response = await request(shop.app)
		.patch(`/employees/${mariaId}`)
		.set("Cookie", shop.administratorCookie)
		.send({ role });
	expect(response.status).toBe(200);
}

// Усе, що могли б змінити запити Марії. Її власний запис змінює сам тест
async function shopState() {
	const paths = [
		"/employees",
		"/products",
		"/products?archived=true",
		`/products/${sugar}/movements`,
		`/products/${cups}/movements`,
	];
	const state = [];
	for (const path of paths) {
		const response = await request(shop.app)
			.get(path)
			.set("Cookie", shop.administratorCookie);
		expect(response.status).toBe(200);
		state.push(response.body);
	}
	const [list, ...rest] = state;
	return [
		list.employees.filter(({ id }: { id: number }) => id !== mariaId),
		...rest,
	];
}

const petro = {
	firstName: "Petro",
	lastName: "Bondar",
	username: "petro",
	email: "petro@example.com",
	phone: "+380501112233",
	role: "worker",
	password: "correct horse battery",
};

// Ролі Марії: з першою дія дозволена, з другою вже ні.
// Рухи записує кожна роль, тому другої ролі для них немає
const employeeWrite = ["administrator", "manager"] as const;
const productWrite = ["manager", "worker"] as const;
const movementWrite = ["manager", undefined] as const;

describe("a change while the body arrives comes before every other error", () => {
	describe.each([
		[employeeWrite, "POST", "/employees", "{}"],
		[employeeWrite, "POST", "/employees", '{"username"'],
		[employeeWrite, "POST", "/employees", JSON.stringify(petro)],
		[employeeWrite, "PATCH", "/employees/1", "{}"],
		[employeeWrite, "PATCH", "/employees/1", "{username}"],
		[employeeWrite, "PATCH", "/employees/1", '{"firstName":"Olha"}'],
		[employeeWrite, "PATCH", "/employees/abc", '{"firstName":"Olha"}'],
		[employeeWrite, "PATCH", "/employees/99", '{"firstName":"Olha"}'],
		[
			employeeWrite,
			"PATCH",
			"/employees/2",
			`{"username":"${administrator.username}"}`,
		],
		[employeeWrite, "PATCH", "/employees/1/contacts", "{}"],
		[employeeWrite, "PATCH", "/employees/1/contacts", "{email}"],
		[employeeWrite, "PATCH", "/employees/abc/contacts", '{"email":"a@b.co"}'],
		[employeeWrite, "PATCH", "/employees/99/contacts", '{"email":"a@b.co"}'],
		[
			employeeWrite,
			"PATCH",
			"/employees/2/contacts",
			`{"email":"${administrator.email}"}`,
		],
		[productWrite, "POST", "/products", "{}"],
		[productWrite, "POST", "/products", "{name}"],
		[productWrite, "POST", "/products", '{"name":"Цукор","unit":"piece"}'],
		[productWrite, "PATCH", "/products/1", "{}"],
		[productWrite, "PATCH", "/products/1", "{name}"],
		[productWrite, "PATCH", "/products/abc", '{"name":"Мед"}'],
		[productWrite, "PATCH", "/products/99", '{"name":"Мед"}'],
		[productWrite, "PATCH", "/products/1", '{"name":"Чашка"}'],
		[movementWrite, "POST", "/products/1/receipts", "{}"],
		[movementWrite, "POST", "/products/1/receipts", "{quantity}"],
		[movementWrite, "POST", "/products/abc/issues", '{"quantity":1}'],
		[movementWrite, "POST", "/products/99/issues", '{"quantity":1}'],
		[movementWrite, "POST", "/products/1/issues", '{"quantity":1}'],
	] as const)("%s: %s %s %s", ([allowed, refused], method, path, body) => {
		beforeEach(() => shop.setRole(mariaId, allowed));

		test("401 for a deactivated employee", async () => {
			const before = await shopState();

			const response = await changeWhileSending(
				() => shop.setDeactivatedAt(mariaId, new Date()),
				method,
				path,
				body,
			);

			expect(response).toEqual(unauthorized);
			expect(await shopState()).toEqual(before);
		});

		if (!refused) return;

		test("403 for a changed role", async () => {
			const before = await shopState();

			const response = await changeWhileSending(
				() => changeMariaRole(refused),
				method,
				path,
				body,
			);

			expect(response).toEqual(wrongRole);
			expect(await shopState()).toEqual(before);
		});
	});
});

describe("a session that ends while the body arrives", () => {
	async function signOut() {
		const response = await request(shop.app)
			.post("/auth/logout")
			.set("Cookie", mariaCookie);
		expect(response.status).toBe(204);
	}

	async function deactivate() {
		const response = await request(shop.app)
			.post(`/employees/${mariaId}/deactivate`)
			.set("Cookie", shop.administratorCookie);
		expect(response.status).toBe(200);
	}

	async function resetPassword() {
		const issued = await request(shop.app)
			.post(`/employees/${mariaId}/password-reset`)
			.set("Cookie", shop.administratorCookie);
		expect(issued.status).toBe(201);
		const response = await request(shop.app)
			.post("/auth/password-reset/confirm")
			.set("Authorization", `Bearer ${issued.body.code}`)
			.send({ newPassword: "new secret passphrase" });
		expect(response.status).toBe(204);
	}

	function expire() {
		shop.db
			.update(sessions)
			.set({ expiresAt: new Date() })
			.where(eq(sessions.employeeId, mariaId))
			.run();
	}

	describe.each([
		["sign-out", signOut],
		["deactivation", deactivate],
		["a password reset", resetPassword],
		["expiry", expire],
	])("by %s", (_reason, endSession) => {
		test.each([
			["administrator", "/employees", petro],
			["manager", "/products", { name: "Мед", unit: "piece" }],
			["manager", `/products/${sugar}/receipts`, { quantity: 1 }],
		] as const)(
			"refuses the request of the %s to %s",
			async (role, path, body) => {
				shop.setRole(mariaId, role);
				const before = await shopState();

				const response = await changeWhileSending(
					endSession,
					"POST",
					path,
					JSON.stringify(body),
				);

				expect(response).toEqual(unauthorized);
				expect(await shopState()).toEqual(before);
			},
		);
	});
});

describe("a change just before the write", () => {
	// Серед запитів є успішні та ті, що інакше отримали б 400, 404 або 409
	describe.each([
		[employeeWrite, "POST", "/employees", petro],
		[
			employeeWrite,
			"POST",
			"/employees",
			{ ...petro, email: administrator.email },
		],
		[employeeWrite, "PATCH", "/employees/1", { firstName: "Olha" }],
		[
			employeeWrite,
			"PATCH",
			"/employees/2",
			{ username: administrator.username },
		],
		[employeeWrite, "PATCH", "/employees/99", { firstName: "Olha" }],
		[
			employeeWrite,
			"PATCH",
			"/employees/1/contacts",
			{ email: "new@example.com" },
		],
		[
			employeeWrite,
			"PATCH",
			"/employees/2/contacts",
			{ email: administrator.email },
		],
		[
			employeeWrite,
			"PATCH",
			"/employees/99/contacts",
			{ email: "new@example.com" },
		],
		[employeeWrite, "POST", "/employees/1/deactivate", {}],
		[employeeWrite, "POST", "/employees/2/deactivate", {}],
		[employeeWrite, "POST", "/employees/99/deactivate", {}],
		[employeeWrite, "POST", "/employees/1/password-reset", {}],
		[employeeWrite, "POST", "/employees/2/password-reset", {}],
		[employeeWrite, "POST", "/employees/99/password-reset", {}],
		[employeeWrite, "POST", "/employees/1/activate", {}],
		[employeeWrite, "POST", "/employees/99/activate", {}],
		[productWrite, "POST", "/products", { name: "Мед", unit: "piece" }],
		[productWrite, "POST", "/products", { name: "Цукор", unit: "piece" }],
		[productWrite, "PATCH", "/products/1", { name: "Мед" }],
		[productWrite, "PATCH", "/products/1", { name: "Чашка" }],
		[productWrite, "PATCH", "/products/99", { name: "Мед" }],
		[productWrite, "POST", "/products/1/archive", {}],
		[productWrite, "POST", "/products/2/archive", {}],
		[productWrite, "POST", "/products/1/restore", {}],
		[productWrite, "POST", "/products/99/restore", {}],
		[movementWrite, "POST", "/products/1/receipts", { quantity: 1 }],
		[movementWrite, "POST", "/products/1/receipts", { quantity: 1.5 }],
		[movementWrite, "POST", "/products/99/receipts", { quantity: 1 }],
		[movementWrite, "POST", "/products/2/issues", { quantity: 1 }],
		[movementWrite, "POST", "/products/2/issues", { quantity: 9 }],
	] as const)("%s: %s %s %j", ([allowed, refused], method, path, body) => {
		beforeEach(() => shop.setRole(mariaId, allowed));

		test("401 for an ended session of an active employee", async () => {
			const before = await shopState();
			shop.changeBeforeTransaction(() => endAllSessions(shop.db, mariaId));

			const response = await send(method, path, body, randomUUID());

			expect(response).toEqual(unauthorized);
			expect(await shopState()).toEqual(before);
		});

		if (!refused) return;

		test("403 for a changed role", async () => {
			const before = await shopState();
			shop.changeBeforeTransaction(() => shop.setRole(mariaId, refused));

			const response = await send(method, path, body, randomUUID());

			expect(response).toEqual(wrongRole);
			expect(await shopState()).toEqual(before);
		});
	});

	test.each([
		["the same movement", receipt, 200],
		["a different movement", { quantity: 1 }, 409],
	])(
		"answers a used key with %s as usual for a new administrator, but not without a session",
		async (_name, movement, status) => {
			const path = `/products/${cups}/receipts`;
			const before = await shopState();

			shop.changeBeforeTransaction(() =>
				shop.setRole(mariaId, "administrator"),
			);
			expect((await send("POST", path, movement)).status).toBe(status);

			shop.changeBeforeTransaction(() => endAllSessions(shop.db, mariaId));
			expect(await send("POST", path, movement)).toEqual(unauthorized);
			expect(await shopState()).toEqual(before);
		},
	);
});

describe("a new role that still allows the action", () => {
	test.each([
		["manager", "administrator", "/products", { name: "Мед", unit: "piece" }],
		["manager", "worker", `/products/${sugar}/receipts`, { quantity: 1 }],
		[
			"manager",
			"administrator",
			`/products/${sugar}/receipts`,
			{ quantity: 1 },
		],
		["manager", "administrator", `/products/${cups}/issues`, { quantity: 1 }],
	] as const)(
		"does not refuse the request: from %s to %s, %s",
		async (from, to, path, body) => {
			const whileSending = await changeWhileSending(
				() => changeMariaRole(to),
				"POST",
				path,
				JSON.stringify(body),
			);
			expect(whileSending.status).toBe(201);

			shop.setRole(mariaId, from);
			shop.changeBeforeTransaction(() => shop.setRole(mariaId, to));
			const beforeWrite = await send(
				"POST",
				path,
				"name" in body ? { ...body, name: "Сіль" } : body,
				randomUUID(),
			);
			expect(beforeWrite.status).toBe(201);
		},
	);
});
