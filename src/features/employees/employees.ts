import Sqlite from "better-sqlite3";
import { asc, count, eq, or } from "drizzle-orm";
import type { Database } from "../../shared/db/database.js";
import {
	type EmployeeInput,
	employeeInputSchema,
	normalizeLogin,
	type Registration,
} from "./employee-input.js";
import { hashPassword } from "./password.js";
import { type Employee, employees } from "./schema.js";

async function createEmployee(
	db: Database,
	input: Omit<Registration, "role">,
	access: Pick<Employee, "role" | "confirmationExempt">,
) {
	const { password, ...fields } = input;
	const passwordHash = await hashPassword(password);

	return db
		.insert(employees)
		.values({ ...fields, ...access, passwordHash, createdAt: new Date() })
		.returning()
		.get();
}

export async function createFirstAdministrator(
	db: Database,
	input: EmployeeInput,
) {
	return createEmployee(db, employeeInputSchema.parse(input), {
		role: "administrator",
		confirmationExempt: true,
	});
}

const uniqueFields = ["username", "email", "phone"] as const;
export const takenMessage = "Already taken";
type UniqueField = (typeof uniqueFields)[number];

export function isUniqueField(
	field: keyof EmployeeInput,
): field is UniqueField {
	return uniqueFields.some((uniqueField) => uniqueField === field);
}

// Приймає вже нормалізоване значення: так воно зберігається в базі
export function isTaken(db: Database, field: UniqueField, value: string) {
	return (
		db
			.select({ id: employees.id })
			.from(employees)
			.where(eq(employees[field], value))
			.get() !== undefined
	);
}

export async function registerEmployee(
	db: Database,
	{ role, ...fields }: Registration,
) {
	try {
		const employee = await createEmployee(db, fields, {
			role,
			confirmationExempt: false,
		});
		return { ok: true, employee } as const;
	} catch (error) {
		// Не перевіряємо заздалегідь: дві одночасні реєстрації розрізняє лише база
		if (
			!(error instanceof Sqlite.SqliteError) ||
			error.code !== "SQLITE_CONSTRAINT_UNIQUE"
		) {
			throw error;
		}
		// SQLite називає лише перше зайняте поле, тому перевіряємо всі
		const takenFields = uniqueFields.filter((field) =>
			isTaken(db, field, fields[field]),
		);
		return { ok: false, takenFields } as const;
	}
}

export function listEmployees(
	db: Database,
	{ page, limit }: { page: number; limit: number },
) {
	return {
		employees: db
			.select()
			.from(employees)
			.orderBy(asc(employees.id))
			.limit(limit)
			.offset((page - 1) * limit)
			.all(),
		total: db.select({ total: count() }).from(employees).get()?.total ?? 0,
	};
}

export function findEmployeeByLogin(db: Database, login: string) {
	const identifier = normalizeLogin(login);

	return db
		.select()
		.from(employees)
		.where(
			or(
				eq(employees.username, identifier),
				eq(employees.email, identifier),
				eq(employees.phone, identifier),
			),
		)
		.get();
}

// Поля перелічено явно, щоб хеш пароля не потрапив у відповідь
export function toEmployeeResponse(employee: Employee) {
	return {
		id: employee.id,
		firstName: employee.firstName,
		lastName: employee.lastName,
		username: employee.username,
		email: employee.email,
		phone: employee.phone,
		role: employee.role,
		emailConfirmed: employee.emailConfirmedAt !== null,
		phoneConfirmed: employee.phoneConfirmedAt !== null,
		active: employee.deactivatedAt === null,
	};
}
