import { createTransport } from "nodemailer";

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

export type SendEmail = (message: EmailMessage) => Promise<void>;

// Обмеження на кожен етап: HTTP-запит чекає, доки сервер прийме лист
const timeoutMs = 10_000;

export function createEmailSender({
	host,
	port,
	from,
	credentials,
}: SmtpConfig): SendEmail {
	const transport = createTransport({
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
	});

	return async (message) => {
		await transport.sendMail({ from, ...message });
	};
}
