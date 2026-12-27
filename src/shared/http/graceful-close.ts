import type { Server, ServerResponse } from "node:http";
import type { Socket } from "node:net";

// Викликати до першого з'єднання: стежить за ними від самого початку
export function prepareGracefulClose(server: Server) {
	const connections = new Set<Socket>();
	const activeResponses = new Map<Socket, ServerResponse>();
	let closing = false;

	server.on("connection", (socket) => {
		connections.add(socket);
		socket.once("close", () => connections.delete(socket));
	});
	server.on("request", ({ socket }, res) => {
		activeResponses.set(socket, res);
		res.once("close", () => {
			activeResponses.delete(socket);
			if (closing) socket.end();
		});
	});

	return (onClosed: () => void) => {
		closing = true;
		server.close(onClosed);
		// server.close() лишає з'єднання, які браузер відкрив наперед і ще не
		// використав: через них зупинений сервер приймав би нові запити
		for (const socket of connections) {
			const response = activeResponses.get(socket);
			if (!response) {
				socket.destroy();
			} else if (!response.headersSent) {
				// Клієнт знатиме, що наступний запит треба слати новим з'єднанням
				response.setHeader("Connection", "close");
			}
		}
	};
}
