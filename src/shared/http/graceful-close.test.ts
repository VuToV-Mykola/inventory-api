import { once } from "node:events";
import { createServer, type Server, type ServerResponse } from "node:http";
import { type AddressInfo, connect, type Socket } from "node:net";
import { afterEach, beforeEach, expect, test } from "vitest";
import { prepareGracefulClose } from "./graceful-close.js";

const request = "GET / HTTP/1.1\r\nHost: localhost\r\n\r\n";

let server: Server;
let gracefulClose: ReturnType<typeof prepareGracefulClose>;
let handled: ServerResponse[];
let clients: Socket[];

beforeEach(async () => {
	handled = [];
	clients = [];
	// Обробник не відповідає сам: тест вирішує, коли запит завершиться
	server = createServer((_req, res) => {
		handled.push(res);
	});
	gracefulClose = prepareGracefulClose(server);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
});

afterEach(() => {
	for (const client of clients) client.destroy();
	server.closeAllConnections();
	server.close();
});

// Повертає з'єднання, яке сервер уже прийняв, і весь отриманий ним текст
async function openConnection() {
	const { port } = server.address() as AddressInfo;
	const accepted = once(server, "connection");
	const client = connect(port, "127.0.0.1");
	clients.push(client);
	const connection = { client, received: "" };
	client.setEncoding("utf8").on("data", (text) => {
		connection.received += text;
	});
	await accepted;
	return connection;
}

async function sendRequest(client: Socket) {
	const arrived = once(server, "request");
	client.write(request);
	await arrived;
}

test("closes a connection that has not sent a request yet", async () => {
	const { client } = await openConnection();
	const disconnected = once(client, "close");

	await new Promise<void>((resolve) => gracefulClose(resolve));
	await disconnected;

	expect(handled).toHaveLength(0);
}, 2000);

test("finishes the current request and then closes its connection", async () => {
	const connection = await openConnection();
	const disconnected = once(connection.client, "close");
	await sendRequest(connection.client);

	const closed = new Promise<void>((resolve) => gracefulClose(resolve));
	handled[0]?.end("done");
	await closed;
	await disconnected;

	expect(connection.received).toContain("200 OK");
	expect(connection.received).toMatch(/connection: close/i);
	expect(connection.received).toContain("done");
}, 2000);
