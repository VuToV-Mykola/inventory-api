import cookieParser from "cookie-parser";
import { type RequestHandler, Router } from "express";
import type { Database } from "../../shared/db/database.js";
import { HttpError } from "../../shared/http/errors.js";
import type { Employee } from "../employees/schema.js";
import { findSessionEmployee } from "./sessions.js";

export const sessionCookieName = "session";

declare global {
	namespace Express {
		// Заповнює requireSession: у публічних маршрутах цих значень немає
		interface Locals {
			employee: Employee;
			sessionToken: string;
		}
	}
}

export function requireSession(db: Database): RequestHandler {
	const router = Router();

	router.use(cookieParser());
	router.use((req, res, next) => {
		const token: unknown = req.cookies[sessionCookieName];
		// cookie-parser перетворює значення з префіксом "j:" на об'єкт
		const employee =
			typeof token === "string" ? findSessionEmployee(db, token) : undefined;
		if (typeof token !== "string" || !employee) {
			throw new HttpError(401, "Unauthorized");
		}
		res.locals.employee = employee;
		res.locals.sessionToken = token;
		next();
	});

	return router;
}
