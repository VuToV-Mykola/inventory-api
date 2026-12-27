import Sqlite from "better-sqlite3";
import { and, asc, count, eq, isNull, or } from "drizzle-orm";
import type { Database } from "../../shared/db/database.js";
import {
	confirmedAtFields,
	deleteConfirmationCode,
	deleteConfirmationCodes,
} from "../auth/confirmation-codes.js";
import { deletePasswordReset } from "../auth/password-resets.js";
import { contactTypes } from "../auth/schema.js";
import {
	endAllSessions,
	endOtherSessions,
	findSessionEmployee,
} from "../auth/sessions.js";
import {
	type ContactChange,
	type EmployeeInput,
	employeeInputSchema,
	normalizeLogin,
	type Registration,
} from "./employee-input.js";
import { hashPassword, verifyPassword } from "./password.js";
import { type Employee, employees } from "./schema.js";

// Приймає і транзакцію, тому пароль хешують заздалегідь: вона синхронна
function insertEmployee(
	db: Pick<Database, "insert">,
	employee: Omit<Registration, "password"> &
		Pick<Employee, "passwordHash" | "confirmationExempt">,
) {
	return db
		.insert(employees)
		.values({ ...employee, createdAt: new Date() })
		.returning()
		.get();
}

export async function createFirstAdministrator(
	db: Database,
	input: EmployeeInput,
) {
	const { password, ...fields } = employeeInputSchema.parse(input);
	return insertEmployee(db, {
		...fields,
		passwordHash: await hashPassword(password),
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
export function isTaken(
	db: Pick<Database, "select">,
	field: UniqueField,
	value: string,
) {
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
	{
		administratorId,
		registration: { password, ...fields },
	}: { administratorId: number; registration: Registration },
) {
	const passwordHash = await hashPassword(password);

	try {
		return db.transaction(
			(tx) => {
				// Хешування асинхронне: за цей час адміністратора могли деактивувати.
				// Стоїть перед записом, щоб він не дізнався, які поля зайняті
				if (!isActive(tx, administratorId)) {
					return { ok: false, reason: "administrator is deactivated" } as const;
				}

				const employee = insertEmployee(tx, {
					...fields,
					passwordHash,
					confirmationExempt: false,
				});
				return { ok: true, employee } as const;
			},
			// Блокує запис від початку, а не після читання адміністратора
			{ behavior: "immediate" },
		);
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
		return { ok: false, reason: "taken fields", takenFields } as const;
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

interface AccessChange {
	id: number;
	administratorId: number;
}

// Приймає і транзакцію: інші домени теж перевіряють автора зміни разом із самою зміною
export function isActive(db: Pick<Database, "select">, id: number) {
	return (
		db
			.select({ id: employees.id })
			.from(employees)
			.where(and(eq(employees.id, id), isNull(employees.deactivatedAt)))
			.get() !== undefined
	);
}

export function deactivateEmployee(
	db: Database,
	{ id, administratorId }: AccessChange,
) {
	return db.transaction(
		(tx) => {
			// Інакше двоє адміністраторів могли б одночасно деактивувати одне одного
			if (!isActive(tx, administratorId)) {
				return { ok: false, reason: "administrator is deactivated" } as const;
			}

			const employee = tx
				.select()
				.from(employees)
				.where(eq(employees.id, id))
				.get();
			if (!employee) return { ok: false, reason: "unknown employee" } as const;
			// Повторна деактивація не змінює часу першої
			if (employee.deactivatedAt) return { ok: true, employee } as const;

			endAllSessions(tx, id);
			deleteConfirmationCodes(tx, id);
			deletePasswordReset(tx, id);
			const deactivated = tx
				.update(employees)
				.set({ deactivatedAt: new Date() })
				.where(eq(employees.id, id))
				.returning()
				.get();
			return { ok: true, employee: deactivated } as const;
		},
		// Блокує запис від початку, а не після читання адміністратора
		{ behavior: "immediate" },
	);
}

export function activateEmployee(
	db: Database,
	{ id, administratorId }: AccessChange,
) {
	return db.transaction(
		(tx) => {
			// Інакше щойно деактивований адміністратор міг би повернути собі доступ
			if (!isActive(tx, administratorId)) {
				return { ok: false, reason: "administrator is deactivated" } as const;
			}

			const employee = tx
				.update(employees)
				.set({ deactivatedAt: null })
				.where(eq(employees.id, id))
				.returning()
				.get();
			if (!employee) return { ok: false, reason: "unknown employee" } as const;
			return { ok: true, employee } as const;
		},
		{ behavior: "immediate" },
	);
}

export function changeContacts(
	db: Database,
	{ id, administratorId, contacts }: AccessChange & { contacts: ContactChange },
) {
	return db.transaction(
		(tx) => {
			// Стоїть першою: деактивований адміністратор не має дізнатися, які контакти зайняті
			if (!isActive(tx, administratorId)) {
				return { ok: false, reason: "administrator is deactivated" } as const;
			}

			const employee = tx
				.select()
				.from(employees)
				.where(eq(employees.id, id))
				.get();
			if (!employee) return { ok: false, reason: "unknown employee" } as const;

			const changes = contactTypes.flatMap((contact) => {
				const value = contacts[contact];
				return value === undefined || value === employee[contact]
					? []
					: [{ contact, value }];
			});
			// Запис уже заблоковано, тому між перевіркою і зміною контакт не займуть
			const takenFields = changes
				.filter(({ contact, value }) => isTaken(tx, contact, value))
				.map(({ contact }) => contact);
			if (takenFields.length > 0) {
				return { ok: false, reason: "taken contact", takenFields } as const;
			}

			let corrected = employee;
			for (const { contact, value } of changes) {
				corrected = tx
					.update(employees)
					.set({ [contact]: value, [confirmedAtFields[contact]]: null })
					.where(eq(employees.id, id))
					.returning()
					.get();
				deleteConfirmationCode(tx, id, contact);
				if (contact === "email") deletePasswordReset(tx, id);
			}
			return { ok: true, employee: corrected } as const;
		},
		// Блокує запис від початку, а не після читання адміністратора
		{ behavior: "immediate" },
	);
}

interface PasswordChange {
	// Працівник, прочитаний до перевірки пароля
	employee: Employee;
	sessionToken: string;
	currentPassword: string;
	newPassword: string;
}

export async function changePassword(
	db: Database,
	{ employee, sessionToken, currentPassword, newPassword }: PasswordChange,
) {
	if (!(await verifyPassword(employee.passwordHash, currentPassword))) {
		return { ok: false, reason: "wrong password" } as const;
	}
	const passwordHash = await hashPassword(newPassword);

	return db.transaction(
		(tx) => {
			// Хешування асинхронне: за цей час сесія могла завершитися, а пароль змінитися
			const current = findSessionEmployee(tx, sessionToken);
			if (!current) return { ok: false, reason: "session ended" } as const;
			if (current.passwordHash !== employee.passwordHash) {
				return { ok: false, reason: "password already changed" } as const;
			}

			tx.update(employees)
				.set({ passwordHash })
				.where(eq(employees.id, employee.id))
				.run();
			endOtherSessions(tx, employee.id, sessionToken);
			deletePasswordReset(tx, employee.id);
			return { ok: true } as const;
		},
		// Блокує запис від початку, а не після читання працівника
		{ behavior: "immediate" },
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
		active: employee.deactivatedAt === null,
	};
}
