import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { loadConfig } from "../../shared/config/config.js";
import { type Database, openDatabase } from "../../shared/db/database.js";
import { employeeInputSchema } from "./employee-input.js";

// cancelled пояснює людині, що перервана команда нічого не змінила
function createPrompt(cancelled: string) {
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
		process.stderr.write(`\n${cancelled}\n`);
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

export type Prompt = Pick<ReturnType<typeof createPrompt>, "ask" | "askHidden">;

export async function askUntilValid(
	ask: (label: string) => Promise<string>,
	label: string,
	findProblem: (value: string) => string | undefined,
) {
	while (true) {
		const value = await ask(label);
		const problem = findProblem(value);
		if (problem === undefined) return value;
		console.error(`${label}: ${problem}`);
	}
}

export async function askNewPassword({ askHidden }: Pick<Prompt, "askHidden">) {
	while (true) {
		const password = await askUntilValid(
			askHidden,
			"Password",
			(value) =>
				employeeInputSchema.shape.password.safeParse(value).error?.issues[0]
					?.message,
		);
		if ((await askHidden("Repeat password")) === password) {
			return password;
		}
		console.error("Password: The two passwords are different");
	}
}

export async function runTerminalCommand(
	cancelled: string,
	command: (db: Database, prompt: Prompt) => Promise<void>,
) {
	try {
		if (!process.stdin.isTTY) {
			throw new Error("This command needs an interactive terminal");
		}

		const { databasePath } = loadConfig(process.env);
		const connection = openDatabase(databasePath);
		const prompt = createPrompt(cancelled);

		try {
			await command(connection.db, prompt);
		} finally {
			prompt.close();
			connection.close();
		}
	} catch (error) {
		console.error(error instanceof Error ? error.message : error);
		process.exitCode = 1;
	}
}
