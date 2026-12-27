import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { pino } from "pino";
import type { Response } from "supertest";
import { createFirstAdministrator } from "../../features/employees/employees.js";
import { openDatabase } from "../db/database.js";

export const silentLogger = pino({ level: "silent" });
export const password = "correct horse battery";

// Стан кожного щойно створеного працівника у відповідях API
export const newEmployeeState = {
	emailConfirmed: false,
	phoneConfirmed: false,
	active: true,
};

// Адміністратор із createTestDatabase, яким його показує API
export const administrator = {
	id: 1,
	firstName: "Olena",
	lastName: "Koval",
	username: "olena-koval",
	email: "olena@example.com",
	phone: "+380671234567",
	role: "administrator",
	...newEmployeeState,
};

let databaseNumber = 0;

// name різний у кожному файлі тестів: файли виконуються паралельно
export async function createTestDatabase(name: string) {
	// Окремий файл на кожен тест: базу невдалого тесту можна дослідити
	databaseNumber += 1;
	const connection = openDatabase(`data/test/${name}-${databaseNumber}.db`);
	migrate(connection.db, { migrationsFolder: "drizzle" });
	await createFirstAdministrator(connection.db, {
		firstName: "Olena",
		lastName: "Koval",
		username: "Olena-Koval",
		email: "Olena@Example.com",
		phone: "+380 (67) 123-45-67",
		password,
	});
	return connection;
}

// Береться вручну: supertest не надсилає Secure cookie через звичайний HTTP
export function sessionCookie(response: Response) {
	const header = response.get("Set-Cookie")?.[0] ?? "";
	return header.split(";")[0] ?? "";
}
