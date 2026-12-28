import { eq } from "drizzle-orm";
import type { Database } from "../../shared/db/database.js";
import { type Employee, employees } from "../employees/schema.js";
import type { createCodeRequestCounter } from "./code-request-limits.js";
import { isConfirmed } from "./confirmed-contacts.js";
import { issueResetCode } from "./password-resets.js";

function refusalReason(employee: Employee, telegramUserId: number) {
	if (employee.deactivatedAt) return "deactivated employee";
	if (!isConfirmed(employee, "phone")) return "unconfirmed phone number";
	// Номер міг перейти до іншої людини, а акаунт до неї не переходить
	if (employee.telegramUserId !== telegramUserId) {
		return "another Telegram account";
	}
	return undefined;
}

interface PhoneResetRequest {
	phone: string;
	telegramUserId: number;
	countRequest: ReturnType<typeof createCodeRequestCounter>;
}

// Приймає транзакцію: код і запис про оброблене повідомлення мають з'явитися разом
export function requestPhoneResetCode(
	tx: Pick<Database, "select" | "insert">,
	{ phone, telegramUserId, countRequest }: PhoneResetRequest,
) {
	const employee = tx
		.select()
		.from(employees)
		.where(eq(employees.phone, phone))
		.get();
	if (!employee) {
		return { result: "refused", reason: "unknown phone number" } as const;
	}
	const { id: employeeId } = employee;
	const reason = refusalReason(employee, telegramUserId);
	if (reason) return { result: "refused", employeeId, reason } as const;

	// Останньою: спроба без права на код не має витрачати ліміт
	const limit = countRequest(String(employeeId));
	if (limit) return { result: "limited", employeeId, reason: limit } as const;

	const { code } = issueResetCode(tx, { employeeId, way: "phone" });
	return { result: "issued", employeeId, code } as const;
}
