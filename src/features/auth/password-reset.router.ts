import { type Request, type Response, Router } from "express";
import type { Logger } from "pino";
import type { Database } from "../../shared/db/database.js";
import { HttpError, invalidRequest } from "../../shared/http/errors.js";
import { jsonAfterCheck } from "../../shared/http/request-rules.js";
import { resetConfirmationSchema } from "../employees/employee-input.js";
import { findResetCode, resetPassword } from "./password-resets.js";
import { limitResetConfirmations } from "./sign-in-limits.js";

// Код приймаємо лише із заголовка: адреси потрапляють у логи та історію
function bearerCode(req: Request) {
	return req.get("Authorization")?.match(/^Bearer +(\S+)$/i)?.[1] ?? "";
}

interface PasswordResetDependencies {
	db: Database;
	logger: Logger;
}

// Публічний маршрут: працівник, який забув пароль, не може мати сесії
export function createPasswordResetRouter({
	db,
	logger,
}: PasswordResetDependencies) {
	const router = Router();

	function refuse(res: Response, employeeId?: number) {
		logger.warn(
			{ employeeId, reason: "unusable code" },
			"Password reset refused",
		);
		res.set("WWW-Authenticate", "Bearer");
		return new HttpError(401, "Invalid or expired code");
	}

	function requireCode(req: Request, res: Response) {
		const resetCode = findResetCode(db, bearerCode(req));
		if (!resetCode) throw refuse(res);
		return resetCode;
	}

	router.post(
		"/auth/password-reset/confirm",
		limitResetConfirmations(logger),
		// Перед розбором тіла: з недійсним кодом відповідь 401 навіть для зіпсованого JSON
		(req, res, next) => {
			requireCode(req, res);
			next();
		},
		jsonAfterCheck(requireCode),
		async (req, res) => {
			const body = resetConfirmationSchema.safeParse(req.body ?? {});
			if (!body.success) throw invalidRequest(body.error);

			// Для логу: поки пароль хешується, код може зникнути
			const { employeeId } = requireCode(req, res);
			const used = await resetPassword(db, {
				code: bearerCode(req),
				newPassword: body.data.newPassword,
			});
			if (!used) throw refuse(res, employeeId);
			const { way, administratorId } = used;
			logger.info(
				{ employeeId, way, administratorId: administratorId ?? undefined },
				"Password reset",
			);
			res.status(204).end();
		},
	);

	return router;
}
