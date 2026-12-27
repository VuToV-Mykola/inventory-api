import type { RequestHandler } from "express";
import { HttpError } from "../../shared/http/errors.js";
import type { Employee } from "../employees/schema.js";

// Працює лише після requireSession: роль береться з працівника поточної сесії
export function requireRole(...roles: Employee["role"][]): RequestHandler {
	return (_req, res, next) => {
		if (!roles.includes(res.locals.employee.role)) {
			throw new HttpError(403, "Your role does not allow this action");
		}
		next();
	};
}
