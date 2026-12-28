import "dotenv/config";
import {
	cancelledMessage,
	resetAdministratorPassword,
} from "./administrator-password-reset.js";
import { runTerminalCommand } from "./terminal-command.js";

await runTerminalCommand(cancelledMessage, resetAdministratorPassword);
