import { randomUUID } from "node:crypto";
import { type CookieOptions, Router } from "express";
import type { Logger } from "pino";
import { z } from "zod";
import type { Database } from "../../shared/db/database.js";
import { HttpError } from "../../shared/http/errors.js";
import {
	findEmployeeByLogin,
	toEmployeeResponse,
} from "../employees/employees.js";
import { hashPassword, verifyPassword } from "../employees/password.js";
import { sessionCookieName } from "./session-check.js";
import { endSession, startSession } from "./sessions.js";
import { limitSignIns } from "./sign-in-limits.js";

const required = z.string("Required").min(1, "Required");
const loginSchema = z.object({ login: required, password: required });

function cookieOptions(secure: boolean): CookieOptions {
	return { httpOnly: true, sameSite: "lax", path: "/", secure };
}

interface LoginDependencies {
	db: Database;
	logger: Logger;
	cookieSecure: boolean;
}

// Публічний маршрут, тому окремо від решти: його підключають раніше за перевірку сесії
export function createLoginRouter({
	db,
	logger,
	cookieSecure,
}: LoginDependencies) {
	const router = Router();
	// Для невідомого логіну перевіряємо цей хеш: час відповіді не видає різниці
	const dummyHash = hashPassword(randomUUID());

	// limitSignIns також розбирає тіло запиту
	router.post("/auth/login", ...limitSignIns(logger), async (req, res) => {
		const body = loginSchema.safeParse(req.body ?? {});
		if (!body.success) {
			throw new HttpError(
				400,
				"Invalid request",
				Object.fromEntries(
					body.error.issues
						// Порожній шлях означає, що саме тіло не є об'єктом
						.filter((issue) => issue.path.length > 0)
						.map((issue) => [issue.path.join("."), issue.message]),
				),
			);
		}

		const { login, password } = body.data;
		const employee = findEmployeeByLogin(db, login);
		const passwordMatches = await verifyPassword(
			employee?.passwordHash ?? (await dummyHash),
			password,
		);

		// Причину бачить лише лог: відповідь не показує, хто працює в магазині
		const refuse = (reason: string) => {
			logger.warn({ employeeId: employee?.id, reason }, "Sign-in refused");
			return new HttpError(401, "Invalid login or password");
		};
		if (!employee) throw refuse("unknown login");
		if (!passwordMatches) throw refuse("wrong password");

		const session = startSession(db, employee);
		if (!session.ok) throw refuse(session.reason);

		res.cookie(sessionCookieName, session.token, {
			...cookieOptions(cookieSecure),
			expires: session.expiresAt,
		});
		res.json(toEmployeeResponse(session.employee));
	});

	return router;
}

export function createAuthRouter(db: Database, cookieSecure: boolean) {
	const router = Router();

	router.get("/auth/me", (_req, res) => {
		res.json(toEmployeeResponse(res.locals.employee));
	});

	router.post("/auth/logout", (_req, res) => {
		endSession(db, res.locals.sessionToken);
		res.clearCookie(sessionCookieName, cookieOptions(cookieSecure));
		res.status(204).end();
	});

	return router;
}
