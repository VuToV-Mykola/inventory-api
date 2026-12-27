import { randomUUID } from "node:crypto";
import { type CookieOptions, json, Router } from "express";
import type { Logger } from "pino";
import { z } from "zod";
import type { Database } from "../../shared/db/database.js";
import { HttpError, invalidRequest } from "../../shared/http/errors.js";
import { passwordChangeSchema } from "../employees/employee-input.js";
import {
	changePassword,
	findEmployeeByLogin,
	toEmployeeResponse,
} from "../employees/employees.js";
import { hashPassword, verifyPassword } from "../employees/password.js";
import { sessionCookieName } from "./session-check.js";
import { endSession, startSession } from "./sessions.js";
import { limitPasswordChanges, limitSignIns } from "./sign-in-limits.js";

const required = z.string("Required").min(1, "Required");
const loginSchema = z.object({ login: required, password: required });

function cookieOptions(secure: boolean): CookieOptions {
	return { httpOnly: true, sameSite: "lax", path: "/", secure };
}

interface AuthDependencies {
	db: Database;
	logger: Logger;
	cookieSecure: boolean;
}

// Публічний маршрут, тому окремо від решти: його підключають раніше за перевірку сесії
export function createLoginRouter({
	db,
	logger,
	cookieSecure,
}: AuthDependencies) {
	const router = Router();
	// Для невідомого логіну перевіряємо цей хеш: час відповіді не видає різниці
	const dummyHash = hashPassword(randomUUID());

	// limitSignIns також розбирає тіло запиту
	router.post("/auth/login", ...limitSignIns(logger), async (req, res) => {
		const body = loginSchema.safeParse(req.body ?? {});
		if (!body.success) throw invalidRequest(body.error);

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

export function createAuthRouter({
	db,
	cookieSecure,
}: Pick<AuthDependencies, "db" | "cookieSecure">) {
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

// Окремо від решти: потребує підтверджених контактів
export function createPasswordRouter({
	db,
	logger,
}: Pick<AuthDependencies, "db" | "logger">) {
	const router = Router();

	router.post(
		"/auth/password",
		json(),
		limitPasswordChanges(logger),
		async (req, res) => {
			const body = passwordChangeSchema.safeParse(req.body ?? {});
			if (!body.success) throw invalidRequest(body.error);

			const change = await changePassword(db, {
				employee: res.locals.employee,
				sessionToken: res.locals.sessionToken,
				...body.data,
			});
			if (!change.ok) {
				if (change.reason === "session ended") {
					throw new HttpError(401, "Unauthorized");
				}
				// Пароль, змінений паралельним запитом, теж уже не поточний
				throw new HttpError(400, "Invalid request", {
					currentPassword: "Incorrect password",
				});
			}
			res.status(204).end();
		},
	);

	return router;
}
