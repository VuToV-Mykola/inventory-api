import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import type { Logger } from "pino";
import { HttpError } from "../../shared/http/errors.js";
import {
	createSlidingWindow,
	createSlidingWindowStore,
	type WindowOptions,
} from "./sliding-window-store.js";

const minuteMs = 60 * 1000;

interface CodeRequestLimit extends WindowOptions {
	reason: string;
}

const codeRequestLimits: readonly CodeRequestLimit[] = [
	// Першим: відмова за хвилинним лімітом не має витрачати годинний
	{ reason: "minute limit", windowMs: minuteMs, limit: 1 },
	{ reason: "hour limit", windowMs: 60 * minuteMs, limit: 5 },
];

// Те саме правило для запитів, які надходять не через HTTP. Кожен виклик створює
// власні лічильники. Функція рахує спробу і повертає причину відмови, якщо вона є
export function createCodeRequestCounter() {
	const windows = codeRequestLimits.map((options) => ({
		...options,
		window: createSlidingWindow(options),
	}));

	const count = (key: string) =>
		windows.find(({ window, limit }) => window.count(key).totalHits > limit)
			?.reason;
	return Object.assign(count, {
		// Скасовує щойно прийняту спробу, після якої код не вдалося зберегти
		undo: (key: string) => {
			for (const { window } of windows) window.undo(key);
		},
	});
}

function limitRequests(
	logger: Logger,
	{ reason, ...options }: CodeRequestLimit,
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
	return codeRequestLimits.map((limit) => limitRequests(logger, limit));
}
