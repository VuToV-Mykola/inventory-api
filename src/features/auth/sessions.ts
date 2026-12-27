import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lte, ne } from "drizzle-orm";
import type { Database } from "../../shared/db/database.js";
import { type Employee, employees } from "../employees/schema.js";
import { sessions } from "./schema.js";

const sessionLifetimeMs = 7 * 24 * 60 * 60 * 1000;

export function createToken() {
	return randomBytes(32).toString("base64url");
}

export function hashToken(token: string) {
	return createHash("sha256").update(token).digest("hex");
}

// verified: працівник, прочитаний до перевірки пароля
export function startSession(db: Database, verified: Employee) {
	const token = createToken();
	const now = new Date();
	const expiresAt = new Date(now.getTime() + sessionLifetimeMs);

	return db.transaction(
		(tx) => {
			// Перевірка пароля асинхронна: за цей час працівник міг змінитися
			const current = tx
				.select()
				.from(employees)
				.where(eq(employees.id, verified.id))
				.get();
			if (!current || current.deactivatedAt) {
				return { ok: false, reason: "employee is deactivated" } as const;
			}
			if (current.passwordHash !== verified.passwordHash) {
				return {
					ok: false,
					reason: "password changed during sign-in",
				} as const;
			}

			tx.delete(sessions).where(lte(sessions.expiresAt, now)).run();
			tx.insert(sessions)
				.values({
					tokenHash: hashToken(token),
					employeeId: current.id,
					createdAt: now,
					expiresAt,
				})
				.run();
			return { ok: true, token, expiresAt, employee: current } as const;
		},
		// Блокує запис від початку, а не після читання працівника
		{ behavior: "immediate" },
	);
}

export function findSessionEmployee(
	db: Pick<Database, "select">,
	token: string,
) {
	return db
		.select({ employee: employees })
		.from(sessions)
		.innerJoin(employees, eq(sessions.employeeId, employees.id))
		.where(
			and(
				eq(sessions.tokenHash, hashToken(token)),
				gt(sessions.expiresAt, new Date()),
				isNull(employees.deactivatedAt),
			),
		)
		.get()?.employee;
}

export function endSession(db: Database, token: string) {
	db.delete(sessions)
		.where(eq(sessions.tokenHash, hashToken(token)))
		.run();
}

// Лишає лише сесію з цим токеном
export function endOtherSessions(
	db: Pick<Database, "delete">,
	employeeId: number,
	token: string,
) {
	db.delete(sessions)
		.where(
			and(
				eq(sessions.employeeId, employeeId),
				ne(sessions.tokenHash, hashToken(token)),
			),
		)
		.run();
}

// Приймає і транзакцію: сесії мають зникати разом зі зміною, яка їх завершує
export function endAllSessions(
	db: Pick<Database, "delete">,
	employeeId: number,
) {
	db.delete(sessions).where(eq(sessions.employeeId, employeeId)).run();
}
