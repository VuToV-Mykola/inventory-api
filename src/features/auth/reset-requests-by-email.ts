import { setTimeout as delay } from "node:timers/promises";
import { and, eq } from "drizzle-orm";
import type { Logger } from "pino";
import type { Database } from "../../shared/db/database.js";
import {
	EmailNotAcceptedError,
	type SendEmail,
} from "../../shared/email/email-sender.js";
import {
	type Mailbox,
	MailboxError,
	type ReceivedEmail,
} from "../../shared/email/mailbox.js";
import { employees } from "../employees/schema.js";
import { createCodeRequestCounter } from "./code-request-limits.js";
import { isConfirmed } from "./confirmed-contacts.js";
import {
	hasResetCode,
	issueResetCode,
	resetCodeLifetimeMinutes,
	withdrawResetCode,
} from "./password-resets.js";
import { mailboxPositions } from "./schema.js";

const checkIntervalMs = 30_000;
const longestPauseMs = 60_000;
const oldestRequestMs = 15 * 60 * 1000;

const way = "email";

// Без відповіді на такі листи дві системи не писатимуть одна одній без кінця
const automaticValues = new Map([
	// Усе, крім "no", за яким може бути параметр або коментар
	["auto-submitted", /^(?!no\s*(?:$|[;(]))/i],
	["precedence", /^(?:bulk|list|junk)\b/i],
	// Порожню адресу повернення мають повідомлення про недоставлення
	["return-path", /^(?:<\s*>)?$/],
	["content-type", /^multipart\/report\b/i],
	// Решту заголовків ставлять лише розсилки й автовідповідачі
	...[
		"list-id",
		"list-unsubscribe",
		"x-autoreply",
		"x-auto-reply",
		"x-autorespond",
		"x-autoresponder",
		"x-failed-recipients",
	].map((name) => [name, /^/] as const),
]);
const automaticSender = /^(?:mailer-daemon|postmaster)@/;

function isAutomatic({ headers }: ReceivedEmail) {
	return headers.some(([name, value]) =>
		automaticValues.get(name)?.test(value),
	);
}

// Той самий вигляд, у якому адреса зберігається в записі працівника
function normalizeAddress(address: string) {
	return address.trim().toLowerCase();
}

type MailboxId = Pick<Mailbox, "host" | "user">;

function findPosition(
	db: Pick<Database, "select">,
	{ host, user }: MailboxId,
	uidValidity: number,
) {
	return db
		.select({ lastUid: mailboxPositions.lastUid })
		.from(mailboxPositions)
		.where(
			and(
				eq(mailboxPositions.host, host),
				eq(mailboxPositions.user, user),
				eq(mailboxPositions.uidValidity, uidValidity),
			),
		)
		.get()?.lastUid;
}

function savePosition(
	db: Pick<Database, "insert">,
	{ host, user }: MailboxId,
	position: { uidValidity: number; lastUid: number },
) {
	db.insert(mailboxPositions)
		.values({ host, user, ...position })
		.onConflictDoUpdate({
			target: [mailboxPositions.host, mailboxPositions.user],
			set: position,
		})
		.run();
}

// Лише категорія: текст помилки може містити адресу, код або облікові дані
function failureCategory(error: unknown) {
	if (error instanceof MailboxError) {
		return { reason: error.reason, errorCode: error.code };
	}
	// drizzle загортає помилку SQLite у власну
	const cause = error instanceof Error ? (error.cause ?? error) : error;
	const errorCode =
		cause instanceof Error && "code" in cause ? cause.code : undefined;
	return { reason: "unexpected failure", errorCode };
}

interface ResetRequestDependencies {
	db: Database;
	logger: Logger;
	// Немає, якщо SMTP не налаштовано
	sendEmail: SendEmail | undefined;
	// Немає, якщо IMAP не налаштовано
	mailbox: Mailbox | undefined;
	// Листи з адрес самого магазину не є запитами
	ownAddresses: (string | undefined)[];
	// Тести керують паузами самі
	pause?: (ms: number, signal: AbortSignal) => Promise<unknown>;
}

// Повертає функцію, яка зупиняє перевірки і чекає кінця поточної.
// Після неї базу можна закривати
export function startResetRequestsByEmail({
	db,
	logger,
	sendEmail,
	mailbox,
	ownAddresses,
	pause = (ms, signal) => delay(ms, undefined, { signal }),
}: ResetRequestDependencies) {
	if (!sendEmail || !mailbox) {
		const missing = sendEmail ? "IMAP" : "SMTP";
		logger.warn(
			`${missing} is not configured: password reset by email is not available`,
		);
		return async () => {};
	}
	return startChecks({ db, logger, sendEmail, mailbox, ownAddresses, pause });
}

function startChecks({
	db,
	logger,
	sendEmail,
	mailbox,
	ownAddresses,
	pause,
}: ResetRequestDependencies & {
	sendEmail: SendEmail;
	mailbox: Mailbox;
	pause: (ms: number, signal: AbortSignal) => Promise<unknown>;
}) {
	const controller = new AbortController();
	const { signal } = controller;
	const refusedByLimit = createCodeRequestCounter();
	const ownSenders = new Set(
		ownAddresses.flatMap((address) =>
			address ? [normalizeAddress(address)] : [],
		),
	);

	function refuse(reason: string, employeeId?: number) {
		logger.warn({ employeeId, way, reason }, "Reset code refused");
	}

	// Причина, з якої лист не є запитом, або адреса, за якою шукати працівника
	function readRequest(email: ReceivedEmail) {
		const age = email.receivedAt && Date.now() - email.receivedAt.getTime();
		if (age === undefined || age > oldestRequestMs) {
			return { ignored: "old email" } as const;
		}
		if (isAutomatic(email)) return { ignored: "automatic email" } as const;
		const [address, ...others] = email.from;
		if (!address || others.length > 0) {
			return { ignored: "unclear sender" } as const;
		}
		const sender = normalizeAddress(address);
		if (automaticSender.test(sender)) {
			return { ignored: "automatic email" } as const;
		}
		if (ownSenders.has(sender)) return { ignored: "own address" } as const;
		return { sender } as const;
	}

	// Код і позиція в скриньці зберігаються разом: інакше після збою
	// той самий лист створив би другий код або лишився б без жодного
	function createCode(sender: string, uidValidity: number, uid: number) {
		let countedKey: string | undefined;
		try {
			return db.transaction(
				(tx) => {
					// Лист могла вже обробити інша копія сервера, наприклад під час перезапуску
					const lastUid = findPosition(tx, mailbox, uidValidity);
					if (lastUid === undefined || lastUid >= uid) return undefined;
					savePosition(tx, mailbox, { uidValidity, lastUid: uid });

					const employee = tx
						.select()
						.from(employees)
						.where(eq(employees.email, sender))
						.get();
					if (!employee) return { refusal: "unknown sender" } as const;
					const { id: employeeId, email: to } = employee;
					if (employee.deactivatedAt) {
						return { refusal: "deactivated employee", employeeId } as const;
					}
					if (!isConfirmed(employee, way)) {
						return { refusal: "unconfirmed address", employeeId } as const;
					}
					// Інакше підроблені листи скасовували б код, який працівник уже отримав
					if (hasResetCode(tx, employeeId, way)) {
						return { refusal: "valid code", employeeId } as const;
					}
					const limit = refusedByLimit(String(employeeId));
					if (limit) return { refusal: limit, employeeId } as const;
					countedKey = String(employeeId);
					const { code } = issueResetCode(tx, { employeeId, way });
					return { employeeId, to, code } as const;
				},
				// Блокує запис від початку, а не після читання позиції
				{ behavior: "immediate" },
			);
		} catch (error) {
			// Лічильник у пам'яті не скасовується разом із транзакцією,
			// і тоді повторна обробка листа отримала б відмову
			if (countedKey !== undefined) refusedByLimit.undo(countedKey);
			throw error;
		}
	}

	async function sendCode(employeeId: number, to: string, code: string) {
		try {
			await sendEmail({
				to,
				subject: "Your password reset code",
				text: `Your Inventory password reset code is ${code}. It expires in ${resetCodeLifetimeMinutes} minutes. If you did not request it, ignore this email.`,
			});
		} catch (error) {
			const isNotAccepted = error instanceof EmailNotAcceptedError;
			// Якщо результат невідомий, код лишається: лист міг дійти
			if (isNotAccepted) withdrawResetCode(db, code);
			const reason = isNotAccepted ? "not accepted" : "unknown result";
			logger.error({ employeeId, way, reason }, "Reset code was not sent");
		}
	}

	async function checkMailbox() {
		const { uidValidity, lastUid, emailsFrom, close } =
			await mailbox.open(signal);
		const position = findPosition(db, mailbox, uidValidity);
		let emails: ReceivedEmail[] = [];
		try {
			// Перший запуск і нова нумерація починаються з кінця скриньки
			if (position !== undefined) {
				emails = await emailsFrom(position + 1, [...automaticValues.keys()]);
			}
		} finally {
			await close();
		}

		const newEmails = emails
			.filter(({ uid }) => uid > (position ?? 0))
			.sort((first, second) => first.uid - second.uid);
		for (const email of newEmails) {
			// Решту прочитає наступний запуск
			if (signal.aborted) return;
			if (email.subject.trim().toUpperCase() !== "RESET") continue;
			const { ignored, sender } = readRequest(email);
			if (ignored) {
				refuse(ignored);
				continue;
			}
			const created = createCode(sender, uidValidity, email.uid);
			if (!created) continue;
			if (created.code === undefined) {
				refuse(created.refusal, created.employeeId);
				continue;
			}
			const { employeeId, to, code } = created;
			logger.info({ employeeId, way }, "Reset code issued");
			await sendCode(employeeId, to, code);
		}

		// Один запис для решти листів: після довгої перерви їх можуть бути тисячі.
		// Рахуємо й листи, яких сервер не зміг показати, щоб не просити їх знову
		moveToEnd(uidValidity, Math.max(lastUid, newEmails.at(-1)?.uid ?? 0));
	}

	function moveToEnd(uidValidity: number, lastUid: number) {
		db.transaction(
			(tx) => {
				const saved = findPosition(tx, mailbox, uidValidity);
				if (saved !== undefined && saved >= lastUid) return;
				savePosition(tx, mailbox, { uidValidity, lastUid });
			},
			{ behavior: "immediate" },
		);
	}

	async function run() {
		let pauseMs = checkIntervalMs;
		while (!signal.aborted) {
			try {
				await checkMailbox();
				pauseMs = checkIntervalMs;
			} catch (error) {
				if (signal.aborted) return;
				logger.warn(failureCategory(error), "Mailbox was not checked");
				pauseMs = Math.min(pauseMs * 2, longestPauseMs);
			}
			// Помилка очікування означає лише зупинку
			await pause(pauseMs, signal).catch(() => {});
		}
	}

	const finished = run();
	return async () => {
		controller.abort();
		await finished;
	};
}
