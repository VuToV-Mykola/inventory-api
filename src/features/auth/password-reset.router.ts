import { json, type RequestHandler, Router } from "express";
import type { Logger } from "pino";
import type { Database } from "../../shared/db/database.js";
import type { SendEmail } from "../../shared/email/email-sender.js";
import { HttpError, invalidRequest } from "../../shared/http/errors.js";
import {
	resetConfirmationSchema,
	resetRequestSchema,
} from "../employees/employee-input.js";
import {
	createPasswordReset,
	resetLifetimeHours,
	resetPassword,
} from "./password-resets.js";
import { sendingFailure } from "./sending-failure.js";
import { limitResetRequests } from "./sign-in-limits.js";

function resetLink(pageUrl: string, token: string) {
	const link = new URL(pageUrl);
	// Адреса сторінки може вже мати власні параметри
	link.searchParams.set("token", token);
	return link.href;
}

interface PasswordResetDependencies {
	db: Database;
	logger: Logger;
	sendEmail: SendEmail | undefined;
	passwordResetUrl: string | undefined;
}

// Публічні маршрути: працівник, який забув пароль, не може мати сесії
export function createPasswordResetRouter({
	db,
	logger,
	sendEmail,
	passwordResetUrl,
}: PasswordResetDependencies) {
	const router = Router();

	// Стоїть перед лімітом і перевіркою тіла: без SMTP кожен запит отримує 503
	const requireEmailService: RequestHandler = (_req, _res, next) => {
		if (!sendEmail || !passwordResetUrl) {
			throw new HttpError(503, "Password reset is not available");
		}
		next();
	};

	async function sendResetLink(email: string) {
		if (!sendEmail || !passwordResetUrl) return;
		const reset = createPasswordReset(db, email);
		if (!reset.ok) {
			const { employeeId, reason } = reset;
			logger.warn({ employeeId, reason }, "Password reset link not created");
			return;
		}
		try {
			await sendEmail({
				to: email,
				subject: "Reset your password",
				text: `Open this link to set a new password for Inventory. It works once and expires in ${resetLifetimeHours} hour. If you did not request it, ignore this email.\n\n${resetLink(passwordResetUrl, reset.token)}`,
			});
		} catch (error) {
			// Токен лишається: інколи лист доходить, хоча сервер повідомив про помилку
			logger.error(
				{
					employeeId: reset.employeeId,
					...sendingFailure(error, {
						secret: reset.token,
						replacement: "[token]",
					}),
				},
				"Password reset link was not sent",
			);
		}
	}

	// limitResetRequests також розбирає тіло запиту
	router.post(
		"/auth/password-reset/request",
		requireEmailService,
		...limitResetRequests(logger),
		(req, res) => {
			const body = resetRequestSchema.safeParse(req.body ?? {});
			if (!body.success) throw invalidRequest(body.error);

			// Відповідаємо до пошуку працівника: час відповіді не видає, чи він існує
			res.status(202).end();
			sendResetLink(body.data.email).catch((error: unknown) => {
				logger.error({ err: error }, "Password reset request failed");
			});
		},
	);

	router.post("/auth/password-reset/confirm", json(), async (req, res) => {
		const body = resetConfirmationSchema.safeParse(req.body ?? {});
		if (!body.success) throw invalidRequest(body.error);

		if (!(await resetPassword(db, body.data))) {
			throw new HttpError(400, "Invalid or expired link");
		}
		res.status(204).end();
	});

	return router;
}
