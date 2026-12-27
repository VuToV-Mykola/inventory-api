import { json, type Request, type RequestHandler } from "express";
import { ipKeyGenerator, type Options, rateLimit } from "express-rate-limit";
import type { Logger } from "pino";
import { HttpError } from "../../shared/http/errors.js";
import { normalizeLogin } from "../employees/employee-input.js";

// Обмежувач стоїть до перевірки тіла запиту, тому логіна може не бути
function requestLogin(req: Request) {
	const login: unknown = req.body?.login;
	return typeof login === "string" ? login : undefined;
}

function limitFailures(
	logger: Logger,
	reason: string,
	options: Pick<Options, "limit"> &
		Partial<Pick<Options, "skip" | "keyGenerator">>,
) {
	return rateLimit({
		windowMs: 15 * 60 * 1000,
		standardHeaders: "draft-8",
		legacyHeaders: false,
		logger,
		// Спробу враховано одразу, а після відповіді знято, якщо це не 401.
		// Тому паралельні запити не обходять ліміт, а відповіді 429 не рахуються
		skipSuccessfulRequests: true,
		requestWasSuccessful: (_req, res) => res.statusCode !== 401,
		handler: () => {
			logger.warn({ reason }, "Sign-in refused");
			throw new HttpError(
				429,
				"Too many failed sign-in attempts, try again later",
			);
		},
		...options,
	});
}

// Разом із розбором тіла, бо порядок важливий: заблокована IP-адреса
// не розбирає тіло і не створює нових лічильників для вигаданих логінів
export function limitSignIns(logger: Logger): RequestHandler[] {
	return [
		limitFailures(logger, "IP address limit", { limit: 100 }),
		json(),
		limitFailures(logger, "login limit", {
			limit: 10,
			skip: (req) => !requestLogin(req),
			// ipKeyGenerator зводить IPv6 до підмережі /56: адресу в ній легко змінити
			keyGenerator: (req) =>
				`${ipKeyGenerator(req.ip ?? "")} ${normalizeLogin(requestLogin(req) ?? "")}`,
		}),
	];
}
