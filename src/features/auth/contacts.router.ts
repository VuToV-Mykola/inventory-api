import { json, type RequestHandler, Router } from "express";
import type { Logger } from "pino";
import { z } from "zod";
import type { Database } from "../../shared/db/database.js";
import type { SendEmail } from "../../shared/email/email-sender.js";
import { HttpError, invalidRequest } from "../../shared/http/errors.js";
import { toEmployeeResponse } from "../employees/employees.js";
import { limitCodeRequests } from "./code-request-limits.js";
import {
	codeLifetimeMinutes,
	confirmContact,
	createConfirmationCode,
	isConfirmed,
} from "./confirmation-codes.js";
import { type ContactType, contactTypes } from "./schema.js";

const confirmationSchema = z.object({ code: z.string("Required") });

type SendCode = (contactValue: string, code: string) => Promise<void>;

function emailCodeSender(sendEmail: SendEmail): SendCode {
	return (to, code) =>
		sendEmail({
			to,
			subject: "Your confirmation code",
			text: `Your Inventory confirmation code is ${code}. It expires in ${codeLifetimeMinutes} minutes. If you did not request it, ignore this email.`,
		});
}

function unavailable() {
	return new HttpError(503, "Confirmation of this contact is not available");
}

function requestedContact(value: unknown): ContactType {
	const contact = contactTypes.find((known) => known === value);
	if (!contact) throw new HttpError(404, "Not found");
	return contact;
}

// Поштовий сервер може повторити текст листа у своїй відмові, тому код прибираємо.
// Повний об'єкт помилки не логуємо: ця відмова є в кількох його полях
function sendingFailure(error: unknown, code: string) {
	const reason = error instanceof Error ? error.message : String(error);
	return {
		reason: reason.replaceAll(code, "[code]"),
		errorCode: error instanceof Error && "code" in error ? error.code : null,
	};
}

interface ContactsDependencies {
	db: Database;
	logger: Logger;
	sendEmail: SendEmail | undefined;
}

export function createContactsRouter({
	db,
	logger,
	sendEmail,
}: ContactsDependencies) {
	const router = Router();
	const senders: Record<ContactType, SendCode | undefined> = {
		email: sendEmail && emailCodeSender(sendEmail),
		// SMS додасть тікет 08
		phone: undefined,
	};

	// Стоїть перед лімітом: ці відмови нічого не надсилають, тому не рахуються
	const requireSendable: RequestHandler = (req, res, next) => {
		const contact = requestedContact(req.params.contact);
		if (isConfirmed(res.locals.employee, contact)) {
			throw new HttpError(409, "This contact is already confirmed");
		}
		if (!senders[contact]) throw unavailable();
		next();
	};

	router.post(
		"/auth/contacts/:contact/code",
		requireSendable,
		...limitCodeRequests(logger),
		async (req, res) => {
			const contact = requestedContact(req.params.contact);
			const sendCode = senders[contact];
			if (!sendCode) throw unavailable();

			const created = createConfirmationCode(db, {
				sessionToken: res.locals.sessionToken,
				contact,
			});
			if (!created.ok) throw new HttpError(401, "Unauthorized");

			try {
				await sendCode(created.contactValue, created.code);
			} catch (error) {
				// Код лишається: інколи лист доходить, хоча сервер повідомив про помилку
				logger.error(
					{
						employeeId: res.locals.employee.id,
						contact,
						...sendingFailure(error, created.code),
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
