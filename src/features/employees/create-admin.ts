import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { loadConfig } from "../../shared/config/config.js";
import { type Database, openDatabase } from "../../shared/db/database.js";
import { type EmployeeInput, employeeInputSchema } from "./employee-input.js";
import {
	createFirstAdministrator,
	isTaken,
	isUniqueField,
	takenMessage,
} from "./employees.js";

function createPrompt() {
	let hidden = false;
	// readline сам показує введені символи, тому ховаємо їх на рівні виводу
	const output = new Writable({
		write(chunk, _encoding, done) {
			if (!hidden) process.stdout.write(chunk);
			done();
		},
	});
	const readline = createInterface({
		input: process.stdin,
		output,
		terminal: true,
		// Без історії: стрілка вгору не має повернути введений пароль
		historySize: 0,
	});

	let finished = false;
	// Ctrl+C або Ctrl+D закриває readline, і відповіді на питання вже не буде
	readline.on("close", () => {
		if (finished) return;
		process.stderr.write("\nCancelled. No administrator was created.\n");
		process.exit(1);
	});

	return {
		ask: (label: string) => readline.question(`${label}: `),
		askHidden: async (label: string) => {
			const answer = readline.question(`${label}: `);
			// Саме питання вже виведено, далі ховаємо все, що друкує людина
			hidden = true;
			try {
				return await answer;
			} finally {
				hidden = false;
				process.stdout.write("\n");
			}
		},
		close: () => {
			finished = true;
			readline.close();
		},
	};
}

type Prompt = ReturnType<typeof createPrompt>;

function findProblem(db: Database, field: keyof EmployeeInput, value: string) {
	const result = employeeInputSchema.shape[field].safeParse(value);
	if (!result.success) return result.error.issues[0]?.message;

	return isUniqueField(field) && isTaken(db, field, result.data)
		? takenMessage
		: undefined;
}

async function askField(
	db: Database,
	field: keyof EmployeeInput,
	label: string,
	ask: (label: string) => Promise<string>,
) {
	while (true) {
		const value = await ask(label);
		const problem = findProblem(db, field, value);
		if (problem === undefined) return value;
		console.error(`${label}: ${problem}`);
	}
}

async function askPassword(db: Database, prompt: Prompt) {
	while (true) {
		const password = await askField(
			db,
			"password",
			"Password",
			prompt.askHidden,
		);
		if ((await prompt.askHidden("Repeat password")) === password) {
			return password;
		}
		console.error("Password: The two passwords are different");
	}
}

async function run() {
	if (!process.stdin.isTTY) {
		throw new Error("This command needs an interactive terminal");
	}

	const { databasePath } = loadConfig(process.env);
	const connection = openDatabase(databasePath);
	const { db } = connection;
	const prompt = createPrompt();

	try {
		const administrator = await createFirstAdministrator(db, {
			firstName: await askField(db, "firstName", "First name", prompt.ask),
			lastName: await askField(db, "lastName", "Last name", prompt.ask),
			username: await askField(db, "username", "Username", prompt.ask),
			email: await askField(db, "email", "Email", prompt.ask),
			phone: await askField(db, "phone", "Phone number", prompt.ask),
			password: await askPassword(db, prompt),
		});
		console.log(`Administrator ${administrator.username} created`);
	} finally {
		prompt.close();
		connection.close();
	}
}

try {
	await run();
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
}
