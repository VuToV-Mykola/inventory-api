import { json, Router } from "express";
import { z } from "zod";
import type { Database } from "../../shared/db/database.js";
import { HttpError, invalidRequest } from "../../shared/http/errors.js";
import { requireRole } from "../auth/role-check.js";
import { contactChangeSchema, registrationSchema } from "./employee-input.js";
import {
	activateEmployee,
	changeContacts,
	deactivateEmployee,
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

const idSchema = wholeNumber(Number.MAX_SAFE_INTEGER, "Invalid id");

function employeeNotFound() {
	return new HttpError(404, "Employee not found");
}

// Неправильний id не може належати працівнику, тому відповідь та сама, що й для невідомого
function employeeId(value: unknown) {
	const id = idSchema.safeParse(value);
	if (!id.success) throw employeeNotFound();
	return id.data;
}

function takenError(message: string, fields: string[]) {
	return new HttpError(
		409,
		message,
		Object.fromEntries(fields.map((field) => [field, takenMessage])),
	);
}

function accessChangeError(
	reason: "unknown employee" | "administrator is deactivated",
) {
	return reason === "unknown employee"
		? employeeNotFound()
		: new HttpError(401, "Unauthorized");
}

export function createEmployeesRouter(db: Database) {
	const router = Router();

	router.post(
		"/employees",
		requireRole("administrator"),
		json(),
		async (req, res) => {
			const body = registrationSchema.safeParse(req.body ?? {});
			if (!body.success) throw invalidRequest(body.error);

			const registration = await registerEmployee(db, {
				administratorId: res.locals.employee.id,
				registration: body.data,
			});
			if (!registration.ok) {
				throw registration.reason === "taken fields"
					? takenError("Employee already exists", registration.takenFields)
					: accessChangeError(registration.reason);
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

	router.post(
		"/employees/:id/deactivate",
		requireRole("administrator"),
		(req, res) => {
			const id = employeeId(req.params.id);
			const administratorId = res.locals.employee.id;
			if (id === administratorId) {
				throw new HttpError(409, "You cannot deactivate yourself");
			}

			const deactivation = deactivateEmployee(db, { id, administratorId });
			if (!deactivation.ok) throw accessChangeError(deactivation.reason);
			res.json(toEmployeeResponse(deactivation.employee));
		},
	);

	router.post(
		"/employees/:id/activate",
		requireRole("administrator"),
		(req, res) => {
			const activation = activateEmployee(db, {
				id: employeeId(req.params.id),
				administratorId: res.locals.employee.id,
			});
			if (!activation.ok) throw accessChangeError(activation.reason);
			res.json(toEmployeeResponse(activation.employee));
		},
	);

	router.patch(
		"/employees/:id/contacts",
		requireRole("administrator"),
		json(),
		(req, res) => {
			const id = employeeId(req.params.id);
			const body = contactChangeSchema.safeParse(req.body ?? {});
			if (!body.success) throw invalidRequest(body.error);

			const change = changeContacts(db, {
				id,
				administratorId: res.locals.employee.id,
				contacts: body.data,
			});
			if (!change.ok) {
				throw change.reason === "taken contact"
					? takenError("Contact already taken", change.takenFields)
					: accessChangeError(change.reason);
			}
			res.json(toEmployeeResponse(change.employee));
		},
	);

	return router;
}
