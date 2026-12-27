import type { RequestHandler } from "express";
import { HttpError } from "../../shared/http/errors.js";
import { isConfirmed } from "./confirmation-codes.js";
import { contactTypes } from "./schema.js";

// Працює лише після requireSession. Працівника щоразу читають із бази,
// тому доступ відкривається і закривається без нового входу
export const requireConfirmedContacts: RequestHandler = (_req, res, next) => {
	const { employee } = res.locals;
	if (
		!employee.confirmationExempt &&
		!contactTypes.every((contact) => isConfirmed(employee, contact))
	) {
		throw new HttpError(403, "Confirm your email and phone number first");
	}
	next();
};
