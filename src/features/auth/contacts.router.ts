import { json, type RequestHandler, Router } from "express";
import type { Logger } from "pino";
import { z } from "zod";
import type { Database } from "../../shared/db/database.js";
import type { SendEmail } from "../../shared/email/email-sender.js";
import { HttpError, invalidRequest } from "../../shared/http/errors.js";
import type { TelegramBot } from "../../shared/telegram/telegram-bot.js";
import { toEmployeeResponse } from "../employees/employees.js";
import type { Employee } from "../employees/schema.js";
import { limitCodeRequests } from "./code-request-limits.js";
import {
	codeLifetimeMinutes,
	confirmContact,
	createConfirmationCode,
} from "./confirmation-codes.js";
import { isConfirmed } from "./confirmed-contacts.js";
import { type ContactType, contactTypes } from "./schema.js";
import { sendingFailure } from "./sending-failure.js";
import { findTelegramChat } from "./telegram-chats.js";

const confirmationSchema = z.object({ code: z.string("Required") });

interface Recipient {
	contactValue: string;
	// Є лише для номера телефону
	telegramUserId: number | null;
}

interface CodeSender {
	// Що працівник має зробити, перш ніж йому можна буде надіслати код
	missingStep?: (contactValue: string) => string | undefined;
	send: (recipient: Recipient, code: string) => Promise<void>;
}

function codeText(code: string) {
	return `Your Inventory confirmation code is ${code}. It expires in ${codeLifetimeMinutes} minutes.`;
}

function emailCodeSender(sendEmail: SendEmail): CodeSender {
	return {
		send: ({ contactValue }, code) =>
			sendEmail({
				to: contactValue,
				subject: "Your confirmation code",
				text: `${codeText(code)} If you did not request it, ignore this email.`,
			}),
	};
}

function telegramCodeSender(db: Database, bot: TelegramBot): CodeSender {
	return {
		missingStep: (phone) =>
			findTelegramChat(db, phone) === undefined
				? `Open ${bot.link} and share your phone number first`
				: undefined,
		send: async ({ telegramUserId }, code) => {
			if (telegramUserId === null) throw new Error("The phone has no chat");
			// У приватному чаті його id збігається з id людини
			await bot.sendMessage(telegramUserId, codeText(code));
		},
	};
}

function unavailable() {
	return new HttpError(503, "Confirmation of this contact is not available");
}

function requestedContact(value: unknown): ContactType {
	const contact = contactTypes.find((known) => known === value);
	if (!contact) throw new HttpError(404, "Not found");
	return contact;
}

// Номер можна підтвердити ще раз, коли ним поділився інший акаунт Telegram:
// коди скидання отримує лише той, з яким номер підтверджено
function needsNoCode(db: Database, employee: Employee, contact: ContactType) {
	if (!isConfirmed(employee, contact)) return false;
	return (
		contact !== "phone" ||
		findTelegramChat(db, employee.phone) === employee.telegramUserId
	);
}

interface ContactsDependencies {
	db: Database;
	logger: Logger;
	sendEmail: SendEmail | undefined;
	telegramBot: TelegramBot | undefined;
}

export function createContactsRouter({
	db,
	logger,
	sendEmail,
	telegramBot,
}: ContactsDependencies) {
	const router = Router();
	const senders: Record<ContactType, CodeSender | undefined> = {
		email: sendEmail && emailCodeSender(sendEmail),
		phone: telegramBot && telegramCodeSender(db, telegramBot),
	};

	// Стоїть перед лімітом: ці відмови нічого не надсилають, тому не рахуються
	const requireSendable: RequestHandler = (req, res, next) => {
		const contact = requestedContact(req.params.contact);
		const { employee } = res.locals;
		if (needsNoCode(db, employee, contact)) {
			throw new HttpError(409, "This contact is already confirmed");
		}
		const sender = senders[contact];
		if (!sender) throw unavailable();
		const missingStep = sender.missingStep?.(employee[contact]);
		if (missingStep) throw new HttpError(409, missingStep);
		next();
	};

	router.post(
		"/auth/contacts/:contact/code",
		requireSendable,
		...limitCodeRequests(logger),
		async (req, res) => {
			const contact = requestedContact(req.params.contact);
			const sender = senders[contact];
			if (!sender) throw unavailable();

			const created = createConfirmationCode(db, {
				sessionToken: res.locals.sessionToken,
				contact,
			});
			if (!created.ok) {
				if (created.reason === "session ended") {
					throw new HttpError(401, "Unauthorized");
				}
				// Після перевірки requireSendable номер змінили або його чат зник
				throw new HttpError(409, "Share your phone number with the bot first");
			}

			try {
				await sender.send(created, created.code);
			} catch (error) {
				// Код лишається: інколи повідомлення доходить, хоча сервіс повідомив про помилку
				logger.error(
					{
						employeeId: res.locals.employee.id,
						contact,
						...sendingFailure(error, {
							secret: created.code,
							replacement: "[code]",
						}),
					},
					"Confirmation code was not sent",
				);
				throw new HttpError(502, "The code could not be sent, try again later");
			}
			res.status(202).end();
		},
	);

	router.post("/auth/contacts/:contact/confirm", json(), (req, res) => {
		const contact = requestedContact(req.params.contact);
		const body = confirmationSchema.safeParse(req.body ?? {});
		if (!body.success) throw invalidRequest(body.error);

		const confirmation = confirmContact(db, {
			sessionToken: res.locals.sessionToken,
			contact,
			code: body.data.code,
		});
		if (!confirmation.ok) {
			throw confirmation.reason === "session ended"
				? new HttpError(401, "Unauthorized")
				: new HttpError(400, "Invalid or expired code");
		}
		res.json(toEmployeeResponse(confirmation.employee));
	});

	return router;
}
