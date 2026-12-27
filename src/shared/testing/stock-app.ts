import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import request from "supertest";
import { expect, vi } from "vitest";
import { createApp } from "../../app.js";
import { employees } from "../../features/employees/schema.js";
import { startContactServices } from "./contact-services.js";
import {
	createTestDatabase,
	password,
	sessionCookie,
	silentLogger,
} from "./test-app.js";

const people = {
	petro: { firstName: "Petro", lastName: "Bondar", phone: "+380501112233" },
	maria: { firstName: "Maria", lastName: "Shevchenko", phone: "+380502223344" },
};
type Username = keyof typeof people;

// Застосунок з адміністратором, який уже увійшов. name різний у кожному файлі тестів
export async function startStockApp(name: string) {
	const connection = await createTestDatabase(name);
	const services = await startContactServices(connection.db);
	const app = createApp({
		db: connection.db,
		logger: silentLogger,
		...services.senders,
	});

	async function signIn(login: string) {
		const response = await request(app)
			.post("/auth/login")
			.send({ login, password });
		expect(response.status).toBe(200);
		return sessionCookie(response);
	}

	const administratorCookie = await signIn("olena-koval");

	// Надсилає запит, який має щось створити, і повертає створене
	async function post(path: string, cookie: string, body: object) {
		const response = await request(app)
			.post(path)
			.set("Cookie", cookie)
			.set("Idempotency-Key", randomUUID())
			.send(body);
		expect(response.status).toBe(201);
		return response.body;
	}

	// Контакти ще не підтверджено, тому доступу до складу немає
	async function register(username: Username, role: string) {
		await post("/employees", administratorCookie, {
			...people[username],
			username,
			email: `${username}@example.com`,
			role,
			password,
		});
		return signIn(username);
	}

	function confirmContacts(cookie: string) {
		return services.confirmContacts(app, cookie);
	}

	async function registerConfirmed(username: Username, role: string) {
		const cookie = await register(username, role);
		await confirmContacts(cookie);
		return cookie;
	}

	function setDeactivatedAt(id: number, deactivatedAt: Date | null) {
		connection.db
			.update(employees)
			.set({ deactivatedAt })
			.where(eq(employees.id, id))
			.run();
	}

	// Між перевіркою сесії та транзакцією може виконатися інший запит.
	// Паралельні запити потрапляють у цей момент не завжди, тому відтворюємо його підміною
	function deactivateBeforeTransaction(id: number) {
		const transaction = connection.db.transaction.bind(connection.db);
		vi.spyOn(connection.db, "transaction").mockImplementationOnce((...args) => {
			setDeactivatedAt(id, new Date());
			return transaction(...args);
		});
	}

	return {
		db: connection.db,
		app,
		administratorCookie,
		post,
		register,
		confirmContacts,
		registerConfirmed,
		setDeactivatedAt,
		deactivateBeforeTransaction,
		close: async () => {
			vi.useRealTimers();
			vi.restoreAllMocks();
			await services.close();
			connection.close();
		},
	};
}
