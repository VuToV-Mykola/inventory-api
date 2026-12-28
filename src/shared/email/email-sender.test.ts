import { once } from "node:events";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { SMTPServer } from "smtp-server";
import { afterEach, expect, test } from "vitest";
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
