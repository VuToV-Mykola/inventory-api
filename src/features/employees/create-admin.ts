import "dotenv/config";
import type { Database } from "../../shared/db/database.js";
import { type EmployeeInput, employeeInputSchema } from "./employee-input.js";
import {
	createFirstAdministrator,
	isTaken,
	isUniqueField,
	takenMessage,
} from "./employees.js";
import {
	askNewPassword,
	askUntilValid,
	runTerminalCommand,
} from "./terminal-command.js";

function findProblem(db: Database, field: keyof EmployeeInput, value: string) {
	const result = employeeInputSchema.shape[field].safeParse(value);
	if (!result.success) return result.error.issues[0]?.message;

	return isUniqueField(field) && isTaken(db, field, result.data)
		? takenMessage
		: undefined;
}

await runTerminalCommand(
	"Cancelled. No administrator was created.",
	async (db, prompt) => {
		const askField = (field: keyof EmployeeInput, label: string) =>
			askUntilValid(prompt.ask, label, (value) =>
				findProblem(db, field, value),
			);

		const administrator = await createFirstAdministrator(db, {
			firstName: await askField("firstName", "First name"),
			lastName: await askField("lastName", "Last name"),
			username: await askField("username", "Username"),
			email: await askField("email", "Email"),
			phone: await askField("phone", "Phone number"),
			password: await askNewPassword(prompt),
		});
		console.log(`Administrator ${administrator.username} created`);
	},
);
