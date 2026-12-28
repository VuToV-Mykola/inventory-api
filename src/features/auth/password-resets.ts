import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Database } from "../../shared/db/database.js";
import { hashPassword } from "../employees/password.js";
import { employees } from "../employees/schema.js";
import { isConfirmed } from "./confirmed-contacts.js";
import { type ContactType, resetCodes } from "./schema.js";
import { endAllSessions, hashToken } from "./sessions.js";

const codeLifetimeMinutes = 15;
const codeLifetimeMs = codeLifetimeMinutes * 60 * 1000;
// На старіший лист або повідомлення з проханням про код відповіді вже ніхто не чекає
export const longestResetRequestAgeMs = 15 * 60 * 1000;

// Crockford Base32: без I, L, O та U, які легко сплутати, коли код диктують
const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const codePattern = new RegExp(`^[${alphabet}]{16}$`);

function createCode() {
	// 256 ділиться на 32 без остачі, тому всі символи однаково ймовірні
	const symbols = Array.from(randomBytes(16), (byte) => alphabet[byte % 32]);
	return symbols.join("").replace(/.{4}(?=.)/g, "$&-");
}

// Спільний початок листа і повідомлення в Telegram
export function resetCodeText(code: string) {
	return `Your Inventory password reset code is ${code}. It expires in ${codeLifetimeMinutes} minutes.`;
}

function normalizeCode(code: string) {
	return code.replaceAll("-", "").toUpperCase();
}

type ResetCodeSource =
	{ way: ContactType } | { way: "administrator"; administratorId: number };

// Замінює код того самого способу. Приймає транзакцію викликача: він у ній перевіряє,
// що працівник активний, а для контакту ще й те, що контакт підтверджено
export function issueResetCode(
	db: Pick<Database, "insert">,
	{ employeeId, ...source }: { employeeId: number } & ResetCodeSource,
) {
	const code = createCode();
	const values = {
		codeHash: hashToken(normalizeCode(code)),
		expiresAt: new Date(Date.now() + codeLifetimeMs),
		administratorId:
			source.way === "administrator" ? source.administratorId : null,
	};
	db.insert(resetCodes)
		.values({ employeeId, way: source.way, ...values })
		.onConflictDoUpdate({
			target: [resetCodes.employeeId, resetCodes.way],
			set: values,
		})
		.run();
	return { code, expiresAt: values.expiresAt };
}

// Чи має працівник код цього способу, строк якого не минув
export function hasResetCode(
	db: Pick<Database, "select">,
	employeeId: number,
	way: ResetCodeSource["way"],
) {
	const found = db
		.select({ way: resetCodes.way })
		.from(resetCodes)
		.where(
			and(
				eq(resetCodes.employeeId, employeeId),
				eq(resetCodes.way, way),
				gt(resetCodes.expiresAt, new Date()),
			),
		)
		.get();
	return found !== undefined;
}

// Повертає лише код, яким зараз можна скористатися
export function findResetCode(db: Pick<Database, "select">, code: string) {
	const normalized = normalizeCode(code);
	if (!codePattern.test(normalized)) return undefined;

	const administrators = alias(employees, "administrators");
	const found = db
		.select({
			resetCode: resetCodes,
			employee: employees,
			administrator: administrators,
		})
		.from(resetCodes)
		.innerJoin(employees, eq(resetCodes.employeeId, employees.id))
		.leftJoin(administrators, eq(resetCodes.administratorId, administrators.id))
		.where(
			and(
				eq(resetCodes.codeHash, hashToken(normalized)),
				gt(resetCodes.expiresAt, new Date()),
				isNull(employees.deactivatedAt),
			),
		)
		.get();
	if (!found) return undefined;

	const { resetCode, employee, administrator } = found;
	const { way } = resetCode;
	const isAllowed =
		way === "administrator"
			? administrator?.role === "administrator" && !administrator.deactivatedAt
			: isConfirmed(employee, way);
	return isAllowed ? resetCode : undefined;
}

// Викликати лише після findResetCode: інакше будь-хто змушував би сервер хешувати паролі.
// Повертає використаний код або undefined, якщо він уже не діє
export async function resetPassword(
	db: Database,
	{ code, newPassword }: { code: string; newPassword: string },
) {
	const passwordHash = await hashPassword(newPassword);

	return db.transaction(
		(tx) => {
			// Хешування асинхронне: за цей час код могли використати або відкликати
			const resetCode = findResetCode(tx, code);
			if (!resetCode) return undefined;
			replacePassword(tx, { employeeId: resetCode.employeeId, passwordHash });
			return resetCode;
		},
		// Блокує запис від початку, а не після читання коду
		{ behavior: "immediate" },
	);
}

// Приймає транзакцію: новий пароль, відкликання кодів і кінець сесій мають статися разом
export function replacePassword(
	db: Pick<Database, "update" | "delete">,
	{ employeeId, passwordHash }: { employeeId: number; passwordHash: string },
) {
	db.update(employees)
		.set({ passwordHash })
		.where(eq(employees.id, employeeId))
		.run();
	withdrawResetCodes(db, employeeId);
	endAllSessions(db, employeeId);
}

// Приймає транзакцію: коди мають зникати разом зі зміною, після якої вони не діють.
// Без way відкликає коди всіх способів
export function withdrawResetCodes(
	db: Pick<Database, "delete">,
	employeeId: number,
	way?: ResetCodeSource["way"],
) {
	db.delete(resetCodes)
		.where(
			and(
				eq(resetCodes.employeeId, employeeId),
				way && eq(resetCodes.way, way),
			),
		)
		.run();
}

// Відкликає саме цей код: працівник міг уже отримати новіший того самого способу
export function withdrawResetCode(db: Pick<Database, "delete">, code: string) {
	db.delete(resetCodes)
		.where(eq(resetCodes.codeHash, hashToken(normalizeCode(code))))
		.run();
}

// Для адміністратора, який втрачає доступ або роль: видані ним коди не мають
// запрацювати знову, коли доступ чи роль повернуться
export function withdrawResetCodesIssuedBy(
	db: Pick<Database, "delete">,
	administratorId: number,
) {
	db.delete(resetCodes)
		.where(eq(resetCodes.administratorId, administratorId))
		.run();
}
