import { once } from "node:events";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { SMTPServer } from "smtp-server";
import { afterEach, describe, expect, test } from "vitest";
import { startMailServer } from "../testing/mail-server.js";
import { createEmailSender, EmailNotAcceptedError } from "./email-sender.js";

const message = { to: "petro@example.com", subject: "Test", text: "Hello" };
let cleanups: (() => unknown)[] = [];

afterEach(async () => {
	for (const cleanup of cleanups) await cleanup();
	cleanups = [];
});

function sendTo(
	port: number,
	credentials?: { user: string; password: string },
) {
	const send = createEmailSender({
		host: "127.0.0.1",
		port,
		from: "shop@example.com",
		credentials,
	});
	return send(message).then(
		() => undefined,
		(error: unknown) => error,
	);
}

async function startServer(...args: Parameters<typeof startMailServer>) {
	const server = await startMailServer(...args);
	cleanups.push(server.close);
	return server.smtp.port;
}

async function startTcpServer(onConnection: (socket: Socket) => void) {
	const server = createServer(onConnection).listen(0, "127.0.0.1");
	await once(server, "listening");
	cleanups.push(() => server.close());
	return (server.address() as AddressInfo).port;
}

test("an accepted message is not an error", async () => {
	expect(await sendTo(await startServer())).toBeUndefined();
});

function reply(responseCode: number) {
	return Object.assign(new Error("Refused"), { responseCode });
}

test.each([421, 452, 550])(
	"a reply %i to the message means that it was not accepted",
	async (responseCode) => {
		const port = await startServer(() => {
			throw reply(responseCode);
		});

		expect(await sendTo(port)).toBeInstanceOf(EmailNotAcceptedError);
	},
);

test("a refused recipient means that the message was not accepted", async () => {
	const port = await startServer(undefined, {
		onRcptTo: (_address, _session, done) => done(reply(550)),
	});

	expect(await sendTo(port)).toBeInstanceOf(EmailNotAcceptedError);
});

test("a message without a connection was not accepted", async () => {
	const closed = await startMailServer();
	await closed.close();
	const silent = await startTcpServer((socket) => socket.end());

	const refused = await sendTo(closed.smtp.port);
	expect(refused).toBeInstanceOf(EmailNotAcceptedError);
	expect(refused).toMatchObject({
		message: expect.stringContaining("ECONNREFUSED"),
	});
	expect(await sendTo(silent)).toBeInstanceOf(EmailNotAcceptedError);
});

test("a message was not accepted when TLS failed", async () => {
	const credentials = { user: "shop", password: "smtp secret" };
	// Вбудований сертифікат smtp-server самопідписаний
	const untrusted = await startServer(undefined, { hideSTARTTLS: false });
	expect(await sendTo(untrusted, credentials)).toBeInstanceOf(
		EmailNotAcceptedError,
	);
	const withoutTls = await startServer();
	expect(await sendTo(withoutTls, credentials)).toBeInstanceOf(
		EmailNotAcceptedError,
	);
});

// Обриває з'єднання замість відповіді на команду drop або, якщо це "content",
// після першої частини листа
async function startDroppingServer(drop: string, extension: string) {
	return startTcpServer((socket) => {
		let isContent = false;
		socket.on("error", () => {});
		socket.write("220 localhost\r\n");
		socket.on("data", (chunk) => {
			if (isContent) {
				socket.destroy();
				return;
			}
			// З PIPELINING клієнт надсилає кілька команд разом
			for (const line of chunk.toString().trim().split("\r\n")) {
				const command = line.slice(0, 4).toUpperCase();
				if (command === drop) {
					socket.destroy();
					return;
				}
				isContent = command === "DATA";
				if (isContent) socket.write("354 Go ahead\r\n");
				else if (command === "EHLO") {
					socket.write(`250-localhost\r\n250 ${extension}\r\n`);
				} else socket.write("250 OK\r\n");
			}
		});
	});
}

describe.each(["8BITMIME", "PIPELINING"])("with %s", (extension) => {
	test.each(["MAIL", "RCPT", "DATA"])(
		"a connection lost in reply to %s means that the message was not accepted",
		async (command) => {
			const port = await startDroppingServer(command, extension);

			expect(await sendTo(port)).toBeInstanceOf(EmailNotAcceptedError);
		},
	);

	test("the result is unknown when the connection is lost during the message", async () => {
		const error = await sendTo(await startDroppingServer("content", extension));

		expect(error).toBeInstanceOf(Error);
		expect(error).not.toBeInstanceOf(EmailNotAcceptedError);
	});
});

test("the result is unknown when the connection is lost after the message", async () => {
	const server = new SMTPServer({
		authOptional: true,
		hideSTARTTLS: true,
		disableReverseLookup: true,
		onData: (stream, session) => {
			stream.resume();
			stream.on("end", () => {
				for (const connection of server.connections) {
					if (connection.session === session) connection._socket.destroy();
				}
			});
		},
	});
	server.on("error", () => {});
	server.listen(0, "127.0.0.1");
	await once(server.server, "listening");
	cleanups.push(() => new Promise<void>((done) => server.close(() => done())));
	const { port } = server.server.address() as AddressInfo;

	const error = await sendTo(port);

	expect(error).toBeInstanceOf(Error);
	expect(error).not.toBeInstanceOf(EmailNotAcceptedError);
});
