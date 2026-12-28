import { createTransport, type NodemailerError } from "nodemailer";

export interface SmtpConfig {
	host: string;
	port: number;
	from: string;
	credentials?: { user: string; password: string } | undefined;
}

export interface EmailMessage {
	to: string;
	subject: string;
	text: string;
}

// Сервер точно не прийняв лист. Після будь-якої іншої помилки це невідомо:
// лист міг дійти, хоча відповідь загубилася
export class EmailNotAcceptedError extends Error {
	readonly code: string | undefined;

	constructor(cause: NodemailerError) {
		super(cause.message, { cause });
		this.code = cause.code;
	}
}

export type SendEmail = (message: EmailMessage) => Promise<void>;

// Обмеження на кожен етап: HTTP-запит чекає, доки сервер прийме лист
const timeoutMs = 10_000;

export function createEmailSender({
	host,
	port,
	from,
	credentials,
}: SmtpConfig): SendEmail {
	const options = {
		host,
		port,
		// На порту 465 TLS починається одразу, на інших його вмикає STARTTLS
		secure: port === 465,
		// Без цього nodemailer надіслав би пароль відкритим текстом,
		// якщо сервер не пропонує STARTTLS
		requireTLS: credentials !== undefined,
		auth: credentials && { user: credentials.user, pass: credentials.password },
		connectionTimeout: timeoutMs,
		greetingTimeout: timeoutMs,
		socketTimeout: timeoutMs,
	};

	return async (message) => {
		// Окремий для кожного листа, бо handedOver стосується лише одного надсилання
		const transport = createTransport(options);
		let handedOver = false;
		transport.use("stream", (mail, callback) => {
			// Потік листа створюється ще до MAIL, але читати його nodemailer починає
			// лише після згоди сервера на DATA. До того сервер не має жодної частини листа
			mail.message.processFunc((input) => {
				input.once("resume", () => {
					handedOver = true;
				});
				return input;
			});
			callback();
		});

		try {
			await transport.sendMail({ from, ...message });
		} catch (error) {
			const failure = error as NodemailerError;
			const { responseCode = 0 } = failure;
			const isRefused = responseCode >= 400 && responseCode < 600;
			throw isRefused || !handedOver
				? new EmailNotAcceptedError(failure)
				: error;
		}
	};
}
