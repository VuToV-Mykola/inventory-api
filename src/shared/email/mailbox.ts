import { ImapFlow, type ImapFlowError } from "imapflow";

export interface ImapConfig {
	host: string;
	port: number;
	user: string;
	password: string;
}

export interface ReceivedEmail {
	uid: number;
	// Час, коли лист отримав сервер, а не заголовок Date, який обирає відправник
	receivedAt: Date | undefined;
	subject: string;
	from: string[];
	// Назви малими літерами. Той самий заголовок може повторюватися
	headers: [name: string, value: string][];
}

export interface OpenMailbox {
	uidValidity: number;
	// 0, якщо листів ще не було
	lastUid: number;
	// Без гарантії порядку. Може повернути й останній лист із меншим UID
	emailsFrom: (uid: number, headers: string[]) => Promise<ReceivedEmail[]>;
	close: () => Promise<void>;
}

export interface Mailbox {
	host: string;
	user: string;
	open: (signal: AbortSignal) => Promise<OpenMailbox>;
}

// Не містить тексту початкової помилки: у ньому може бути ім'я користувача
// або відповідь сервера
export class MailboxError extends Error {
	constructor(
		readonly reason: "login failed" | "mailbox not available",
		readonly code?: string | undefined,
	) {
		super(reason);
	}
}

const timeoutMs = 10_000;

function mailboxError(error: unknown) {
	const { authenticationFailed, code } = error as ImapFlowError;
	return new MailboxError(
		authenticationFailed ? "login failed" : "mailbox not available",
		code,
	);
}

function parseHeaders(raw: Buffer | undefined): ReceivedEmail["headers"] {
	// latin1 приймає будь-які байти, а потрібні значення складаються з ASCII
	const lines = (raw?.toString("latin1") ?? "")
		// Довге значення продовжується в рядку, який починається з пробілу
		.replace(/\r?\n(?=[ \t])/g, "")
		.split(/\r?\n/);
	return lines.flatMap((line) => {
		const [, name, value] = line.match(/^([^:\s]+)\s*:(.*)$/) ?? [];
		return name === undefined || value === undefined
			? []
			: [[name.toLowerCase(), value.trim()]];
	});
}

export function createImapMailbox({
	host,
	port,
	user,
	password,
}: ImapConfig): Mailbox {
	async function open(signal: AbortSignal): Promise<OpenMailbox> {
		signal.throwIfAborted();
		const client = new ImapFlow({
			host,
			port,
			// TLS з першого байта, без STARTTLS
			secure: true,
			// Явно: NODE_TLS_REJECT_UNAUTHORIZED=0 не має вимкнути перевірку
			tls: { rejectUnauthorized: true },
			auth: { user, pass: password },
			// imapflow сам пише в лог адреси та відповіді сервера
			logger: false,
			disableAutoIdle: true,
			connectionTimeout: timeoutMs,
			greetingTimeout: timeoutMs,
			socketTimeout: timeoutMs,
		});
		// Без обробника подія error зупинила б процес. Сама помилка приходить і з команди
		client.on("error", () => {});
		// Зупинка сервера обриває команду, яка чекає на відповідь
		const abort = () => client.close();
		signal.addEventListener("abort", abort, { once: true });
		const close = () => {
			signal.removeEventListener("abort", abort);
			client.close();
		};

		try {
			await client.connect();
			const { uidValidity, uidNext, exists } = await client.mailboxOpen(
				"INBOX",
				{ readOnly: true },
			);
			if (!uidValidity) throw new Error("The mailbox has no UIDVALIDITY");
			// Не кожен сервер повідомляє UIDNEXT
			const last =
				uidNext || !exists
					? undefined
					: await client.fetchOne("*", { uid: true });
			return {
				// UIDVALIDITY має 32 біти, тому перетворення точне
				uidValidity: Number(uidValidity),
				lastUid: last ? last.uid : (uidNext || 1) - 1,
				emailsFrom: async (uid, headers) => {
					try {
						const messages = await client.fetchAll(
							`${uid}:*`,
							{ uid: true, envelope: true, internalDate: true, headers },
							{ uid: true },
						);
						return messages.map((message) => ({
							uid: message.uid,
							receivedAt:
								message.internalDate instanceof Date
									? message.internalDate
									: undefined,
							subject: message.envelope?.subject ?? "",
							from: (message.envelope?.from ?? []).map(
								({ address }) => address ?? "",
							),
							headers: parseHeaders(message.headers),
						}));
					} catch (error) {
						throw mailboxError(error);
					}
				},
				close: async () => {
					// Листи вже прочитано, тому невдале прощання нічого не змінює
					await client.logout().catch(() => {});
					close();
				},
			};
		} catch (error) {
			close();
			throw mailboxError(error);
		}
	}

	return { host, user, open };
}
