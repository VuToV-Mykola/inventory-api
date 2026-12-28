import { createHash, randomInt } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Database } from "../../shared/db/database.js";
import { employees } from "../employees/schema.js";
import { confirmedAtFields } from "./confirmed-contacts.js";
import { withdrawResetCodes } from "./password-resets.js";
import { type ContactType, confirmationCodes } from "./schema.js";
import { findSessionEmployee } from "./sessions.js";
import { findTelegramChat } from "./telegram-chats.js";

export const codeLifetimeMinutes = 10;
const maxFailedAttempts = 5;

function hashCode(code: string) {
	return createHash("sha256").update(code).digest("hex");
}

function isCodeFor(employeeId: number, contact: ContactType) {
	return and(
		eq(confirmationCodes.employeeId, employeeId),
		eq(confirmationCodes.contact, contact),
	);
}

interface CodeRequest {
	sessionToken: string;
	contact: ContactType;
}

// Повертає код і того, кому його треба надіслати. Акаунт Telegram обираємо тут один раз:
// підтвердження має записати саме той, який отримав код
export function createConfirmationCode(
	db: Database,
	{ sessionToken, contact }: CodeRequest,
) {
	return db.transaction(
		(tx) => {
			const employee = findSessionEmployee(tx, sessionToken);
			if (!employee) return { ok: false, reason: "session ended" } as const;

			const code = String(randomInt(1_000_000)).padStart(6, "0");
			const contactValue = employee[contact];
			const telegramUserId =
				contact === "phone" ? findTelegramChat(tx, contactValue) : null;
			if (telegramUserId === undefined) {
				return { ok: false, reason: "no chat" } as const;
			}
			const values = {
				contactValue,
				telegramUserId,
				codeHash: hashCode(code),
				failedAttempts: 0,
				expiresAt: new Date(Date.now() + codeLifetimeMinutes * 60 * 1000),
			};
			tx.insert(confirmationCodes)
				.values({ employeeId: employee.id, contact, ...values })
				.onConflictDoUpdate({
					target: [confirmationCodes.employeeId, confirmationCodes.contact],
					set: values,
				})
				.run();
			return { ok: true, code, contactValue, telegramUserId } as const;
		},
		// Блокує запис від початку, а не після читання працівника
		{ behavior: "immediate" },
	);
}

export function confirmContact(
	db: Database,
	{ sessionToken, contact, code }: CodeRequest & { code: string },
) {
	return db.transaction(
		(tx) => {
			const employee = findSessionEmployee(tx, sessionToken);
			if (!employee) return { ok: false, reason: "session ended" } as const;

			const saved = tx
				.select()
				.from(confirmationCodes)
				.where(isCodeFor(employee.id, contact))
				.get();
			if (
				!saved ||
				saved.expiresAt <= new Date() ||
				// Адміністратор міг змінити контакт після надсилання коду
				saved.contactValue !== employee[contact]
			) {
				return { ok: false, reason: "invalid code" } as const;
			}
			const failedAttempts = saved.failedAttempts + 1;
			if (saved.codeHash !== hashCode(code)) {
				if (failedAttempts < maxFailedAttempts) {
					tx.update(confirmationCodes)
						.set({ failedAttempts })
						.where(isCodeFor(employee.id, contact))
						.run();
				} else {
					tx.delete(confirmationCodes)
						.where(isCodeFor(employee.id, contact))
						.run();
				}
				return { ok: false, reason: "invalid code" } as const;
			}

			tx.delete(confirmationCodes).where(isCodeFor(employee.id, contact)).run();
			const { telegramUserId } = saved;
			const isPhone = contact === "phone";
			// Код скидання отримав попередній акаунт, який уже не належить працівнику
			if (isPhone && telegramUserId !== employee.telegramUserId) {
				withdrawResetCodes(tx, employee.id, "phone");
			}
			const confirmed = tx
				.update(employees)
				.set({
					[confirmedAtFields[contact]]: new Date(),
					...(isPhone && { telegramUserId }),
				})
				.where(eq(employees.id, employee.id))
				.returning()
				.get();
			return { ok: true, employee: confirmed } as const;
		},
		{ behavior: "immediate" },
	);
}

// Приймає транзакцію: код має зникати разом зі старим значенням контакту
export function deleteConfirmationCode(
	db: Pick<Database, "delete">,
	employeeId: number,
	contact: ContactType,
) {
	db.delete(confirmationCodes).where(isCodeFor(employeeId, contact)).run();
}

// Приймає транзакцію: коди мають зникати разом із доступом працівника
export function deleteConfirmationCodes(
	db: Pick<Database, "delete">,
	employeeId: number,
) {
	db.delete(confirmationCodes)
		.where(eq(confirmationCodes.employeeId, employeeId))
		.run();
}
