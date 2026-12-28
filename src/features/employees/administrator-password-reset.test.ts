import argon2 from "argon2";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { startStockApp } from "../../shared/testing/stock-app.js";
import {
	administrator,
	newEmployeeState,
	password,
} from "../../shared/testing/test-app.js";
import { resetAdministratorPassword } from "./administrator-password-reset.js";

const newPassword = "a brand new passphrase";
const mariaId = 2;

let shop: Awaited<ReturnType<typeof startStockApp>>;
let output: string[];

beforeEach(async () => {
	shop = await startStockApp("administrator-password-reset");
	output = [];
	for (const method of ["log", "error"] as const) {
		vi.spyOn(console, method).mockImplementation((...args) => {
			output.push(args.join(" "));
		});
	}
});

afterEach(() => shop.close());

// Відповіді людини по черзі. Функція ще й змінює щось, поки команда чекає на відповідь
type Answer = string | (() => string);

// Замінює термінал, якого в тестах немає. Приховані відповіді дає лише askHidden
function runCommand(visible: Answer[], hidden: Answer[] = []) {
	const answerFrom = (answers: Answer[]) => async (label: string) => {
		output.push(label);
		const answer = answers.shift();
		if (answer === undefined) throw new Error(`Unexpected question: ${label}`);
		return typeof answer === "string" ? answer : answer();
	};
	return resetAdministratorPassword(shop.db, {
		ask: answerFrom(visible),
		askHidden: answerFrom(hidden),
	});
}

async function signInStatus(login: string, secret: string) {
	const response = await request(shop.app)
		.post("/auth/login")
		.send({ login, password: secret });
	return response.status;
}

async function sessionStatus(cookie: string) {
	const response = await request(shop.app)
		.get("/auth/me")
		.set("Cookie", cookie);
	return response.status;
}

async function codeStatus(code: string) {
	const response = await request(shop.app)
		.post("/auth/password-reset/confirm")
		.set("Authorization", `Bearer ${code}`)
		.send({ newPassword: "one more new passphrase" });
	return response.status;
}

async function listEmployees(cookie: string) {
	const response = await request(shop.app)
		.get("/employees")
		.set("Cookie", cookie);
	expect(response.status).toBe(200);
	return response.body.employees;
}

async function issueCode(id: number, cookie: string) {
	const { code } = await shop.post(
		`/employees/${id}/password-reset`,
		cookie,
		{},
	);
	return code as string;
}

test("an administrator resets their own password and keeps their record", async () => {
	const mariaCookie = await shop.register("maria", "administrator");
	const code = await issueCode(administrator.id, mariaCookie);
	const before = await listEmployees(mariaCookie);

	await runCommand(["olena-koval", "yes"], [newPassword, newPassword]);

	expect(await sessionStatus(shop.administratorCookie)).toBe(401);
	expect(await signInStatus("olena-koval", password)).toBe(401);
	expect(await codeStatus(code)).toBe(401);
	expect(await signInStatus("olena-koval", newPassword)).toBe(200);
	expect(await listEmployees(mariaCookie)).toEqual(before);
	// Іншого адміністратора скидання не торкається
	expect(await signInStatus("maria", password)).toBe(200);
});

test.each(["Olena-Koval ", " OLENA@example.com", "+380 (67) 123-45-67"])(
	"finds the administrator by the login %j",
	async (login) => {
		await runCommand([login, "yes"], [newPassword, newPassword]);

		expect(await signInStatus("olena-koval", newPassword)).toBe(200);
	},
);

test("confirmed contacts stay confirmed", async () => {
	shop.db.$client.exec(
		"UPDATE employees SET email_confirmed_at = 1, phone_confirmed_at = 1",
	);

	await runCommand(["olena-koval", "yes"], [newPassword, newPassword]);

	const response = await request(shop.app)
		.post("/auth/login")
		.send({ login: "olena-koval", password: newPassword });
	expect(response.body).toEqual({
		...administrator,
		...newEmployeeState,
		emailConfirmed: true,
		phoneConfirmed: true,
	});
});

test("shows whose record it found before it asks for a confirmation", async () => {
	await runCommand(["olena@example.com", "yes"], [newPassword, newPassword]);

	const found = output.findIndex((line) =>
		line.includes("Olena Koval, username olena-koval, administrator"),
	);
	const question = output.findIndex((line) => line.includes('"yes"'));
	expect(found).toBeGreaterThan(-1);
	expect(question).toBeGreaterThan(found);
});

test.each(["", "y", "no", "yes please"])(
	"changes nothing when the confirmation is %j",
	async (answer) => {
		await expect(runCommand(["olena-koval", answer])).rejects.toThrow(
			"Cancelled. No password was changed.",
		);

		expect(await sessionStatus(shop.administratorCookie)).toBe(200);
		expect(await signInStatus("olena-koval", password)).toBe(200);
	},
);

test("asks again for an invalid password and for two different ones, and never shows them", async () => {
	const short = "a".repeat(11);
	const long = "b".repeat(129);
	const different = "another new passphrase";

	await runCommand(
		["olena-koval", "yes"],
		[short, long, newPassword, different, newPassword, newPassword],
	);

	const text = output.join("\n");
	expect(text).toContain("Must have at least 12 characters");
	expect(text).toContain("Must have at most 128 characters");
	expect(text).toContain("The two passwords are different");
	for (const secret of [short, long, newPassword, different]) {
		expect(text).not.toContain(secret);
	}
	expect(await signInStatus("olena-koval", different)).toBe(401);
	expect(await signInStatus("olena-koval", newPassword)).toBe(200);
});

describe("is refused before the confirmation", () => {
	test.each(["nobody", ""])("for the unknown login %j", async (login) => {
		await expect(runCommand([login])).rejects.toThrow("Employee not found");
	});

	test.each(["manager", "worker"])("for a %s", async (role) => {
		const cookie = await shop.register("maria", role);

		await expect(runCommand(["maria"])).rejects.toThrow(
			"Only an active administrator",
		);

		expect(await sessionStatus(cookie)).toBe(200);
		expect(await signInStatus("maria", password)).toBe(200);
	});

	test("for a deactivated administrator", async () => {
		await shop.register("maria", "administrator");
		shop.setDeactivatedAt(mariaId, new Date());

		await expect(runCommand(["maria"])).rejects.toThrow(
			"Only an active administrator",
		);

		shop.setDeactivatedAt(mariaId, null);
		expect(await signInStatus("maria", password)).toBe(200);
	});
});

// Зміна напряму в базі не завершує сесій і не відкликає кодів:
// тест бачить, що цього не зробила й команда
describe.each<[string, () => void]>([
	["a deactivation", () => shop.setDeactivatedAt(mariaId, new Date())],
	["a lost role", () => shop.setRole(mariaId, "manager")],
])("%s after the confirmation changes nothing", (_name, change) => {
	async function expectNoChange(reset: () => Promise<void>) {
		const cookie = await shop.register("maria", "administrator");
		const code = await issueCode(mariaId, shop.administratorCookie);

		await expect(reset()).rejects.toThrow("Only an active administrator");

		shop.setDeactivatedAt(mariaId, null);
		shop.setRole(mariaId, "administrator");
		expect(await sessionStatus(cookie)).toBe(200);
		expect(await signInStatus("maria", newPassword)).toBe(401);
		expect(await signInStatus("maria", password)).toBe(200);
		expect(await codeStatus(code)).toBe(204);
	}

	test("while the command waits for the password", () =>
		expectNoChange(() =>
			runCommand(
				["maria", "yes"],
				[
					() => {
						change();
						return newPassword;
					},
					newPassword,
				],
			),
		));

	test("while the password is being hashed", () =>
		expectNoChange(() => {
			const hash = argon2.hash;
			vi.spyOn(argon2, "hash").mockImplementationOnce(async (...args) => {
				const passwordHash = await hash(...args);
				change();
				return passwordHash;
			});
			return runCommand(["maria", "yes"], [newPassword, newPassword]);
		}));
});

test("a failure during the reset changes nothing", async () => {
	// Збій видалення сесій має скасувати вже записаний пароль
	shop.db.$client.exec(
		"CREATE TRIGGER fail BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'failure'); END",
	);

	// Точний текст: команда друкує його, тому в ньому не має бути хешу пароля
	await expect(
		runCommand(["olena-koval", "yes"], [newPassword, newPassword]),
	).rejects.toThrow(/^failure$/);

	shop.db.$client.exec("DROP TRIGGER fail");
	expect(await sessionStatus(shop.administratorCookie)).toBe(200);
	expect(await signInStatus("olena-koval", password)).toBe(200);
});
