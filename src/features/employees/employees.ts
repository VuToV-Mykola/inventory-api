import { asc, count, eq, or } from "drizzle-orm";
import type { Database } from "../../shared/db/database.js";
import {
	deleteConfirmationCode,
	deleteConfirmationCodes,
} from "../auth/confirmation-codes.js";
import { confirmedAtFields } from "../auth/confirmed-contacts.js";
import {
	issueResetCode,
	withdrawResetCodes,
	withdrawResetCodesIssuedBy,
} from "../auth/password-resets.js";
import { type Author, writeAsAuthor } from "../auth/role-check.js";
import { contactTypes } from "../auth/schema.js";
import {
	endAllSessions,
	endOtherSessions,
	findSessionEmployee,
} from "../auth/sessions.js";
import {
	type EmployeeChange,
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
	employee: Omit<Registration, "password"> & Pick<Employee, "passwordHash">,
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

// Помилки для відповіді: ключ це назва зайнятого поля.
// Викликають у транзакції, яка блокує запис: до її кінця значення не займуть
function takenFieldErrors(
	db: Pick<Database, "select">,
	fields: readonly UniqueField[],
	values: Pick<Employee, UniqueField>,
): Record<string, string> {
	return Object.fromEntries(
		fields
			.filter((field) => isTaken(db, field, values[field]))
			.map((field) => [field, takenMessage]),
	);
}

export async function registerEmployee(
	db: Database,
	{
		author,
		registration: { password, ...fields },
	}: { author: Author; registration: Registration },
) {
	const passwordHash = await hashPassword(password);

	return writeAsAuthor(db, author, (tx) => {
		const errors = takenFieldErrors(tx, uniqueFields, fields);
		if (Object.keys(errors).length > 0) {
			return { ok: false, reason: "refused fields", fields: errors } as const;
		}

		const employee = insertEmployee(tx, { ...fields, passwordHash });
		return { ok: true, employee } as const;
	});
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

// Дія адміністратора з одним працівником
interface EmployeeAction {
	id: number;
	author: Author;
}

export function deactivateEmployee(
	db: Database,
	{ id, author }: EmployeeAction,
) {
	return writeAsAuthor(db, author, (tx, administrator) => {
		if (id === administrator.id) {
			return { ok: false, reason: "own record" } as const;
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
		withdrawResetCodes(tx, id);
		withdrawResetCodesIssuedBy(tx, id);
		const deactivated = tx
			.update(employees)
			.set({ deactivatedAt: new Date() })
			.where(eq(employees.id, id))
			.returning()
			.get();
		return { ok: true, employee: deactivated } as const;
	});
}

export function activateEmployee(db: Database, { id, author }: EmployeeAction) {
	return writeAsAuthor(db, author, (tx) => {
		const employee = tx
			.update(employees)
			.set({ deactivatedAt: null })
			.where(eq(employees.id, id))
			.returning()
			.get();
		if (!employee) return { ok: false, reason: "unknown employee" } as const;
		return { ok: true, employee } as const;
	});
}

export function issueCodeFromAdministrator(
	db: Database,
	{ id, author }: EmployeeAction,
) {
	return writeAsAuthor(db, author, (tx, administrator) => {
		// Інакше той, хто має чужу відкриту сесію, замінив би пароль без поточного
		if (id === administrator.id) {
			return { ok: false, reason: "own record" } as const;
		}

		const employee = tx
			.select()
			.from(employees)
			.where(eq(employees.id, id))
			.get();
		if (!employee) return { ok: false, reason: "unknown employee" } as const;
		if (employee.deactivatedAt) {
			return { ok: false, reason: "deactivated employee" } as const;
		}

		const issued = issueResetCode(tx, {
			employeeId: id,
			way: "administrator",
			administratorId: administrator.id,
		});
		return { ok: true, administratorId: administrator.id, ...issued } as const;
	});
}

// Обслуговує і виправлення даних, і окреме виправлення контактів
export function changeEmployee(
	db: Database,
	{ id, author, change }: EmployeeAction & { change: EmployeeChange },
) {
	return writeAsAuthor(db, author, (tx, administrator) => {
		const employee = tx
			.select()
			.from(employees)
			.where(eq(employees.id, id))
			.get();
		if (!employee) return { ok: false, reason: "unknown employee" } as const;

		// Ненадіслане поле тут має поточне значення, тому не вважається зміненим
		const next = { ...employee, ...change };
		const isChanged = (field: keyof EmployeeChange) =>
			next[field] !== employee[field];

		const fields = takenFieldErrors(tx, uniqueFields.filter(isChanged), next);
		// Автор кожної зміни лишається активним адміністратором, тому в крамниці
		// завжди є хоча б один. Власна незмінена роль не є зміною
		if (id === administrator.id && isChanged("role")) {
			fields.role = "You cannot change your own role";
		}
		if (Object.keys(fields).length > 0) {
			return { ok: false, reason: "refused fields", fields } as const;
		}

		// Надіслані поля пишемо одним записом. Рівне значення контакту нічого не скидає
		const values: Partial<Employee> = { ...change };
		for (const contact of contactTypes.filter(isChanged)) {
			values[confirmedAtFields[contact]] = null;
			deleteConfirmationCode(tx, id, contact);
			withdrawResetCodes(tx, id, contact);
		}
		if (isChanged("phone")) values.telegramUserId = null;
		// Разом із роллю адміністратор втрачає і видані ним коди
		if (isChanged("role")) withdrawResetCodesIssuedBy(tx, id);
		const corrected = tx
			.update(employees)
			.set(values)
			.where(eq(employees.id, id))
			.returning()
			.get();
		return { ok: true, employee: corrected } as const;
	});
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
			withdrawResetCodes(tx, employee.id);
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
