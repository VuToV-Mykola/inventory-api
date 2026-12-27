import { and, eq, gt } from "drizzle-orm";
import type { Database } from "../../shared/db/database.js";
import { hashPassword } from "../employees/password.js";
import { employees } from "../employees/schema.js";
import { isConfirmed } from "./confirmation-codes.js";
import { passwordResets } from "./schema.js";
import { createToken, endAllSessions, hashToken } from "./sessions.js";

export const resetLifetimeHours = 1;

// email уже нормалізовано: так він зберігається в базі
export function createPasswordReset(db: Database, email: string) {
	return db.transaction(
		(tx) => {
			const employee = tx
				.select()
				.from(employees)
				.where(eq(employees.email, email))
				.get();
			const refuse = (reason: string) =>
				({ ok: false, employeeId: employee?.id, reason }) as const;
			if (!employee) return refuse("unknown email");
			if (employee.deactivatedAt) return refuse("employee is deactivated");
			// Адресу могли записати з помилкою, тоді лист отримала б стороння людина
			if (!isConfirmed(employee, "email")) {
				return refuse("email is not confirmed");
			}

			const token = createToken();
			const values = {
				tokenHash: hashToken(token),
				expiresAt: new Date(Date.now() + resetLifetimeHours * 60 * 60 * 1000),
			};
			tx.insert(passwordResets)
				.values({ employeeId: employee.id, ...values })
				.onConflictDoUpdate({ target: passwordResets.employeeId, set: values })
				.run();
			return { ok: true, employeeId: employee.id, token } as const;
		},
		// Блокує запис від початку, а не після читання працівника
		{ behavior: "immediate" },
	);
}

function findPasswordReset(db: Pick<Database, "select">, token: string) {
	return db
		.select()
		.from(passwordResets)
		.where(
			and(
				eq(passwordResets.tokenHash, hashToken(token)),
				gt(passwordResets.expiresAt, new Date()),
			),
		)
		.get();
}

// Повертає false, якщо токен недійсний, використаний або прострочений
export async function resetPassword(
	db: Database,
	{ token, newPassword }: { token: string; newPassword: string },
) {
	// Маршрут публічний: без цієї перевірки будь-хто змушував би сервер хешувати паролі
	if (!findPasswordReset(db, token)) return false;
	const passwordHash = await hashPassword(newPassword);

	return db.transaction(
		(tx) => {
			// Хешування асинхронне: за цей час токен могли використати або видалити
			const reset = findPasswordReset(tx, token);
			if (!reset) return false;

			const { employeeId } = reset;
			tx.update(employees)
				.set({ passwordHash })
				.where(eq(employees.id, employeeId))
				.run();
			deletePasswordReset(tx, employeeId);
			endAllSessions(tx, employeeId);
			return true;
		},
		{ behavior: "immediate" },
	);
}

// Приймає транзакцію: посилання має зникати разом зі зміною, після якої воно не діє
export function deletePasswordReset(
	db: Pick<Database, "delete">,
	employeeId: number,
) {
	db.delete(passwordResets)
		.where(eq(passwordResets.employeeId, employeeId))
		.run();
}
