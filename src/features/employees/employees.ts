import { eq, or } from "drizzle-orm";
import type { Database } from "../../shared/db/database.js";
import {
	type EmployeeInput,
	employeeInputSchema,
	normalizeLogin,
} from "./employee-input.js";
import { hashPassword } from "./password.js";
import { type Employee, employees } from "./schema.js";

async function createEmployee(
	db: Database,
	input: EmployeeInput,
	access: Pick<Employee, "role" | "confirmationExempt">,
) {
	const { password, ...fields } = employeeInputSchema.parse(input);
	const passwordHash = await hashPassword(password);

	return db
		.insert(employees)
		.values({ ...fields, ...access, passwordHash, createdAt: new Date() })
		.returning()
		.get();
}

export function createFirstAdministrator(db: Database, input: EmployeeInput) {
	return createEmployee(db, input, {
		role: "administrator",
		confirmationExempt: true,
	});
}

const uniqueFields = ["username", "email", "phone"] as const;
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
	};
}
