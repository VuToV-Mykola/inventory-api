import { json, type RequestHandler } from "express";
import type { Database } from "../../shared/db/database.js";
import { HttpError } from "../../shared/http/errors.js";
import type { Employee } from "../employees/schema.js";
import { findSessionEmployee } from "./sessions.js";

type Role = Employee["role"];
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

// Автор запиту: чия сесія його надіслала і яким ролям дозволено дію
export interface Author {
	sessionToken: string;
	allowedRoles: readonly Role[];
}

declare global {
	namespace Express {
		// Заповнює requireRole: у маршрутах без нього цього значення немає
		interface Locals {
			author: Author;
		}
	}
}

function checkRole(employee: Employee, allowedRoles: readonly Role[]) {
	if (!allowedRoles.includes(employee.role)) {
		throw new HttpError(403, "Your role does not allow this action");
	}
}

// Працює лише після requireSession: роль береться з працівника поточної сесії.
// Ролі дії вказано тільки тут: наступні перевірки того самого запиту беруть їх з author
export function requireRole(...allowedRoles: Role[]): RequestHandler {
	return (_req, res, next) => {
		checkRole(res.locals.employee, allowedRoles);
		res.locals.author = {
			sessionToken: res.locals.sessionToken,
			allowedRoles,
		};
		next();
	};
}

// Читає сесію і роль знову: під час запиту вони могли змінитися
function requireAuthor(db: Pick<Database, "select">, author: Author) {
	const employee = findSessionEmployee(db, author.sessionToken);
	if (!employee) throw new HttpError(401, "Unauthorized");
	checkRole(employee, author.allowedRoles);
	return employee;
}

// Замінює json() після requireRole. Поки надходило тіло, автор міг втратити доступ:
// тоді 401 або 403 має бути раніше за всі інші помилки, навіть за помилку самого парсера
export function jsonFromAuthor(db: Database): RequestHandler {
	const parse = json();
	return (req, res, next) => {
		parse(req, res, (parsingError?: unknown) => {
			try {
				requireAuthor(db, res.locals.author);
			} catch (refusal) {
				// Парсер викликає цю функцію асинхронно, тому Express не спіймав би помилку сам
				next(refusal);
				return;
			}
			next(parsingError);
		});
	};
}

// Через цю функцію проходить кожен запис, який залежить від ролі.
// Відмова 401 або 403 стоїть перед write, тому не видає, які значення зайняті
export function writeAsAuthor<Result>(
	db: Database,
	author: Author,
	write: (tx: Transaction, employee: Employee) => Result,
) {
	return db.transaction((tx) => write(tx, requireAuthor(tx, author)), {
		// Блокує запис від початку, тому до кінця write ні доступ автора,
		// ні прочитані дані не зміняться
		behavior: "immediate",
	});
}
