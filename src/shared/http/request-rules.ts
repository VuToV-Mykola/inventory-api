import {
	json,
	type Request,
	type RequestHandler,
	type Response,
} from "express";
import { z } from "zod";
import type { HttpError } from "./errors.js";

// Не z.coerce.number(): він приймає також "1e2" і "0x10"
function wholeNumber(max: number, message: string) {
	return z
		.string(message)
		.regex(/^[1-9]\d*$/, message)
		.transform(Number)
		.pipe(z.number().max(max, message));
}

export const pageQuerySchema = z.object({
	page: wholeNumber(
		Number.MAX_SAFE_INTEGER,
		"Must be a whole number, 1 or greater",
	).default(1),
	limit: wholeNumber(100, "Must be a whole number from 1 to 100").default(20),
});

const idSchema = wholeNumber(Number.MAX_SAFE_INTEGER, "Invalid id");

// Неправильний id не може належати жодному запису, тому відповідь та сама, що й для невідомого
export function parseId(value: unknown, notFound: () => HttpError) {
	const id = idSchema.safeParse(value);
	if (!id.success) throw notFound();
	return id.data;
}

// json(), після якого check виконується знову: поки надходило тіло, доступ міг зникнути.
// Відмова check має бути раніше за всі інші помилки, навіть за помилку самого парсера
export function jsonAfterCheck(
	check: (req: Request, res: Response) => void,
): RequestHandler {
	const parse = json();
	return (req, res, next) => {
		parse(req, res, (parsingError?: unknown) => {
			try {
				check(req, res);
			} catch (refusal) {
				// Парсер викликає цю функцію асинхронно, тому Express не спіймав би помилку сам
				next(refusal);
				return;
			}
			next(parsingError);
		});
	};
}
