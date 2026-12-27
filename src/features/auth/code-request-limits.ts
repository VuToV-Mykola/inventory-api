import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import type { Logger } from "pino";
import { HttpError } from "../../shared/http/errors.js";
import { createSlidingWindowStore } from "./sliding-window-store.js";

const minuteMs = 60 * 1000;

function limitRequests(
	logger: Logger,
	reason: string,
	options: { windowMs: number; limit: number },
) {
	return rateLimit({
		...options,
		store: createSlidingWindowStore(options),
		standardHeaders: "draft-8",
		legacyHeaders: false,
		logger,
		// Окремо для кожного контакту, але спільно для всіх сесій працівника
		keyGenerator: (req, res) =>
			`${res.locals.employee.id} ${req.params.contact}`,
		handler: () => {
			logger.warn({ reason }, "Code request refused");
			throw new HttpError(429, "Too many code requests, try again later");
		},
	});
}

// Стоїть після requireSession. Рахує кожен запит, який дійшов сюди, навіть якщо
// повідомлення не вдалося надіслати: інакше збій сервісу знімав би обмеження
export function limitCodeRequests(logger: Logger): RequestHandler[] {
	return [
		// Першим: відмова за хвилинним лімітом не має витрачати годинний
		limitRequests(logger, "minute limit", { windowMs: minuteMs, limit: 1 }),
		limitRequests(logger, "hour limit", { windowMs: 60 * minuteMs, limit: 5 }),
	];
}
