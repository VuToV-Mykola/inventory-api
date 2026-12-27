import { json, type Request, type RequestHandler } from "express";
import { ipKeyGenerator, type Options, rateLimit } from "express-rate-limit";
import type { Logger } from "pino";
import { HttpError } from "../../shared/http/errors.js";
import {
	normalizeLogin,
	passwordChangeSchema,
} from "../employees/employee-input.js";

type LoginField = "login" | "email";

// Обмежувач стоїть до перевірки тіла запиту, тому логіна може не бути
function requestLogin(req: Request, field: LoginField) {
	const login: unknown = req.body?.[field];
	return typeof login === "string" ? login : undefined;
}

interface LimitedAction {
	// Статус, яким відповідає невдала спроба. Якщо його немає, рахується кожен запит
	failureStatus?: number;
	logMessage: string;
	refusal: string;
}

const signIn: LimitedAction = {
	failureStatus: 401,
	logMessage: "Sign-in refused",
	refusal: "Too many failed sign-in attempts, try again later",
};

const passwordChange: LimitedAction = {
	failureStatus: 400,
	logMessage: "Password change refused",
	refusal: "Too many failed password change attempts, try again later",
};

const resetRequest: LimitedAction = {
	logMessage: "Password reset request refused",
	refusal: "Too many password reset requests, try again later",
};

function limitAttempts(
	logger: Logger,
	{ failureStatus, logMessage, refusal }: LimitedAction,
	reason: string,
	options: Pick<Options, "limit"> &
		Partial<Pick<Options, "skip" | "keyGenerator">>,
) {
	return rateLimit({
		windowMs: 15 * 60 * 1000,
		standardHeaders: "draft-8",
		legacyHeaders: false,
		logger,
		// Якщо failureStatus задано, спробу враховано одразу, а після відповіді знято,
		// коли статус інший.
		// Тому паралельні запити не обходять ліміт, а відповіді 429 не рахуються
		skipSuccessfulRequests: failureStatus !== undefined,
		requestWasSuccessful: (_req, res) => res.statusCode !== failureStatus,
		handler: () => {
			logger.warn({ reason }, logMessage);
			throw new HttpError(429, refusal);
		},
		...options,
	});
}

// Разом із розбором тіла, бо порядок важливий: заблокована IP-адреса
// не розбирає тіло і не створює нових лічильників для вигаданих логінів
function limitByAddressAndLogin(
	logger: Logger,
	action: LimitedAction,
	field: LoginField,
): RequestHandler[] {
	return [
		limitAttempts(logger, action, "IP address limit", { limit: 100 }),
		json(),
		limitAttempts(logger, action, `${field} limit`, {
			limit: 10,
			skip: (req) => !requestLogin(req, field),
			// ipKeyGenerator зводить IPv6 до підмережі /56: адресу в ній легко змінити
			keyGenerator: (req) =>
				`${ipKeyGenerator(req.ip ?? "")} ${normalizeLogin(requestLogin(req, field) ?? "")}`,
		}),
	];
}

export function limitSignIns(logger: Logger) {
	return limitByAddressAndLogin(logger, signIn, "login");
}

// Лічильники окремі від входу: після невдалих входів пароль ще можна скинути
export function limitResetRequests(logger: Logger) {
	return limitByAddressAndLogin(logger, resetRequest, "email");
}

// Інакше той, хто має чужу відкриту сесію, міг би підбирати пароль без обмежень.
// Стоїть після requireSession і розбору тіла
export function limitPasswordChanges(logger: Logger): RequestHandler {
	return limitAttempts(logger, passwordChange, "employee limit", {
		limit: 10,
		// Після цього 400 означає лише неправильний поточний пароль
		skip: (req) => !passwordChangeSchema.safeParse(req.body).success,
		keyGenerator: (_req, res) => String(res.locals.employee.id),
	});
}
