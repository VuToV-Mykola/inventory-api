import { eq } from "drizzle-orm";
import type { Database } from "../../shared/db/database.js";
import { replacePassword } from "../auth/password-resets.js";
import { findEmployeeByLogin } from "./employees.js";
import { hashPassword } from "./password.js";
import { type Employee, employees } from "./schema.js";
import { askNewPassword, type Prompt } from "./terminal-command.js";

export const cancelledMessage = "Cancelled. No password was changed.";

function requireActiveAdministrator(employee: Employee | undefined) {
	if (!employee) throw new Error("Employee not found");
	if (employee.role !== "administrator" || employee.deactivatedAt) {
		throw new Error(
			"Only an active administrator can reset a password with this command. No password was changed.",
		);
	}
	return employee;
}

export async function resetAdministratorPassword(db: Database, prompt: Prompt) {
	const login = await prompt.ask("Username, email or phone number");
	const { id, firstName, lastName, username, role } =
		requireActiveAdministrator(findEmployeeByLogin(db, login));

	console.log(`Found: ${firstName} ${lastName}, username ${username}, ${role}`);
	const answer = await prompt.ask('Type "yes" to reset this password');
	if (answer.trim().toLowerCase() !== "yes") throw new Error(cancelledMessage);

	const passwordHash = await hashPassword(await askNewPassword(prompt));
	db.transaction(
		(tx) => {
			// Поки людина вводила пароль, сервер міг змінити роль або забрати доступ
			requireActiveAdministrator(
				tx.select().from(employees).where(eq(employees.id, id)).get(),
			);
			replacePassword(tx, { employeeId: id, passwordHash });
		},
		// Блокує запис від початку, а не після читання працівника
		{ behavior: "immediate" },
	);
	console.log(`Password of ${username} reset. All their sessions ended.`);
}
