import { json, Router } from "express";
import { z } from "zod";
import type { Database } from "../../shared/db/database.js";
import { HttpError, invalidRequest } from "../../shared/http/errors.js";
import { requireRole } from "../auth/role-check.js";
import { registrationSchema } from "./employee-input.js";
import {
	listEmployees,
	registerEmployee,
	takenMessage,
	toEmployeeResponse,
} from "./employees.js";

// Не z.coerce.number(): він приймає також "1e2" і "0x10"
function wholeNumber(max: number, message: string) {
	return z
		.string(message)
		.regex(/^[1-9]\d*$/, message)
		.transform(Number)
		.pipe(z.number().max(max, message));
}

const listQuerySchema = z.object({
	page: wholeNumber(
		Number.MAX_SAFE_INTEGER,
		"Must be a whole number, 1 or greater",
	).default(1),
	limit: wholeNumber(100, "Must be a whole number from 1 to 100").default(20),
});

export function createEmployeesRouter(db: Database) {
	const router = Router();

	router.post(
		"/employees",
		requireRole("administrator"),
		json(),
		async (req, res) => {
			const body = registrationSchema.safeParse(req.body ?? {});
			if (!body.success) throw invalidRequest(body.error);

			const registration = await registerEmployee(db, body.data);
			if (!registration.ok) {
				throw new HttpError(
					409,
					"Employee already exists",
					Object.fromEntries(
						registration.takenFields.map((field) => [field, takenMessage]),
					),
				);
			}
			res.status(201).json(toEmployeeResponse(registration.employee));
		},
	);

	router.get(
		"/employees",
		requireRole("administrator", "manager"),
		(req, res) => {
			const query = listQuerySchema.safeParse(req.query);
			if (!query.success) throw invalidRequest(query.error);

			const { employees, total } = listEmployees(db, query.data);
			res.json({
				employees: employees.map(toEmployeeResponse),
				...query.data,
				total,
			});
		},
	);

	return router;
}
