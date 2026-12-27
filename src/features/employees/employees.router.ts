import { Router } from "express";
import type { Database } from "../../shared/db/database.js";
import { HttpError, invalidRequest } from "../../shared/http/errors.js";
import { pageQuerySchema, parseId } from "../../shared/http/request-rules.js";
import { jsonFromAuthor, requireRole } from "../auth/role-check.js";
import {
	contactChangeSchema,
	employeeChangeSchema,
	registrationSchema,
} from "./employee-input.js";
import {
	activateEmployee,
	changeEmployee,
	deactivateEmployee,
	listEmployees,
	registerEmployee,
	takenMessage,
	toEmployeeResponse,
} from "./employees.js";

function employeeNotFound() {
	return new HttpError(404, "Employee not found");
}

function employeeId(value: unknown) {
	return parseId(value, employeeNotFound);
}

function takenError(message: string, fields: string[]) {
	return new HttpError(
		409,
		message,
		Object.fromEntries(fields.map((field) => [field, takenMessage])),
	);
}

export function createEmployeesRouter(db: Database) {
	const router = Router();
	const parseBody = jsonFromAuthor(db);

	router.post(
		"/employees",
		requireRole("administrator"),
		parseBody,
		async (req, res) => {
			const body = registrationSchema.safeParse(req.body ?? {});
			if (!body.success) throw invalidRequest(body.error);

			const registration = await registerEmployee(db, {
				author: res.locals.author,
				registration: body.data,
			});
			if (!registration.ok) {
				throw takenError("Employee already exists", registration.takenFields);
			}
			res.status(201).json(toEmployeeResponse(registration.employee));
		},
	);

	router.get(
		"/employees",
		requireRole("administrator", "manager"),
		(req, res) => {
			const query = pageQuerySchema.safeParse(req.query);
			if (!query.success) throw invalidRequest(query.error);

			const { employees, total } = listEmployees(db, query.data);
			res.json({
				employees: employees.map(toEmployeeResponse),
				...query.data,
				total,
			});
		},
	);

	router.post(
		"/employees/:id/deactivate",
		requireRole("administrator"),
		(req, res) => {
			const deactivation = deactivateEmployee(db, {
				id: employeeId(req.params.id),
				author: res.locals.author,
			});
			if (!deactivation.ok) {
				throw deactivation.reason === "own record"
					? new HttpError(409, "You cannot deactivate yourself")
					: employeeNotFound();
			}
			res.json(toEmployeeResponse(deactivation.employee));
		},
	);

	router.post(
		"/employees/:id/activate",
		requireRole("administrator"),
		(req, res) => {
			const activation = activateEmployee(db, {
				id: employeeId(req.params.id),
				author: res.locals.author,
			});
			if (!activation.ok) throw employeeNotFound();
			res.json(toEmployeeResponse(activation.employee));
		},
	);

	router.patch(
		"/employees/:id",
		requireRole("administrator"),
		parseBody,
		(req, res) => {
			const id = employeeId(req.params.id);
			// Копія перетворює масив на об'єкт, тому відповідь називає поля і для нього
			const body = employeeChangeSchema.safeParse({ ...req.body });
			if (!body.success) throw invalidRequest(body.error);

			const change = changeEmployee(db, {
				id,
				author: res.locals.author,
				change: body.data,
			});
			if (!change.ok) {
				throw change.reason === "refused fields"
					? new HttpError(409, "Employee cannot be changed", change.fields)
					: employeeNotFound();
			}
			res.json(toEmployeeResponse(change.employee));
		},
	);

	router.patch(
		"/employees/:id/contacts",
		requireRole("administrator"),
		parseBody,
		(req, res) => {
			const id = employeeId(req.params.id);
			const body = contactChangeSchema.safeParse(req.body ?? {});
			if (!body.success) throw invalidRequest(body.error);

			const change = changeEmployee(db, {
				id,
				author: res.locals.author,
				change: body.data,
			});
			if (!change.ok) {
				throw change.reason === "refused fields"
					? new HttpError(409, "Contact already taken", change.fields)
					: employeeNotFound();
			}
			res.json(toEmployeeResponse(change.employee));
		},
	);

	return router;
}
