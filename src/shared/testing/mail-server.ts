import type { AddressInfo } from "node:net";
import { SMTPServer, type SMTPServerOptions } from "smtp-server";
import { createEmailSender } from "../email/email-sender.js";

interface ReceivedEmail {
	from: string | undefined;
	to: string[];
	raw: string;
}

// Справжній SMTP-сервер у процесі тесту. onEmail може відхилити лист винятком
export async function startMailServer(
	onEmail: (email: ReceivedEmail) => unknown = () => {},
	options: SMTPServerOptions = {},
) {
	const emails: ReceivedEmail[] = [];
	const server = new SMTPServer({
		authOptional: true,
		// Вбудований сертифікат smtp-server самопідписаний, клієнт йому не довіряє
		hideSTARTTLS: true,
		disableReverseLookup: true,
		onData: async (stream, { envelope }, done) => {
			try {
				const chunks: Buffer[] = [];
				for await (const chunk of stream) chunks.push(chunk);
				const email = {
					from: envelope.mailFrom ? envelope.mailFrom.address : undefined,
					to: envelope.rcptTo.map(({ address }) => address),
					raw: Buffer.concat(chunks).toString(),
				};
				await onEmail(email);
				emails.push(email);
				done();
			} catch (error) {
				done(error instanceof Error ? error : new Error(String(error)));
			}
		},
		...options,
	});
	// Обрив з'єднання клієнтом не має зупиняти процес тесту
	server.on("error", () => {});
	await new Promise<void>((resolve) => {
		server.listen(0, "127.0.0.1", resolve);
	});
	const { port } = server.server.address() as AddressInfo;
	const smtp = { host: "127.0.0.1", port, from: "shop@example.com" };

	return {
		emails,
		smtp,
		sendEmail: createEmailSender(smtp),
		close: () => new Promise<void>((resolve) => server.close(() => resolve())),
	};
}

export function emailCode(email: ReceivedEmail | undefined) {
	const code = email?.raw.match(/code is (\d{6})\./)?.[1];
	if (!code) throw new Error("The email has no code");
	return code;
}
