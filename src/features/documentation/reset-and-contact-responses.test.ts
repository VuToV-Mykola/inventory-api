import request from "supertest";
import { afterEach, beforeEach, describe, test } from "vitest";
import { createApp } from "../../app.js";
import { expectDescribed } from "../../shared/testing/api-document.js";
import { startContactServices } from "../../shared/testing/contact-services.js";
import {
	emailCode,
	startMailServer,
} from "../../shared/testing/mail-server.js";
import { startStockApp } from "../../shared/testing/stock-app.js";
import { administrator, silentLogger } from "../../shared/testing/test-app.js";

const petroId = 2;

let shop: Awaited<ReturnType<typeof startStockApp>>;

beforeEach(async () => {
	shop = await startStockApp("documentation-reset-and-contacts");
});

afterEach(() => shop.close());

function post(path: string, body?: object, app = shop.app) {
	return request(app)
		.post(path)
		.set("Cookie", shop.administratorCookie)
		.send(body);
}

describe("POST /employees/{id}/password-reset", () => {
	test("201, 404 and 409 match the document", async () => {
		const operation = "POST /employees/{id}/password-reset";
		await shop.register("petro", "worker");

		const issued = await post(`/employees/${petroId}/password-reset`);
		expectDescribed(issued, operation, 201);
		const unknown = await post("/employees/99/password-reset");
		expectDescribed(unknown, operation, 404);
		const own = await post(`/employees/${administrator.id}/password-reset`);
		expectDescribed(own, operation, 409);
	});
});

describe("POST /auth/password-reset/confirm", () => {
	const operation = "POST /auth/password-reset/confirm";

	function confirm(code: string, newPassword = "a brand new passphrase") {
		return request(shop.app)
			.post("/auth/password-reset/confirm")
			.set("Authorization", `Bearer ${code}`)
			.send({ newPassword });
	}

	test("204, 400 and 401 for an unusable reset code match the document", async () => {
		await shop.register("petro", "worker");
		const { code } = await shop.post(
			`/employees/${petroId}/password-reset`,
			shop.administratorCookie,
			{},
		);

		expectDescribed(await confirm(code, "short"), operation, 400);
		expectDescribed(await confirm(code), operation, 204);
		expectDescribed(await confirm(code), operation, 401);
	});
});

describe("POST /auth/contacts/{contact}/code and /confirm", () => {
	const requestCode = "POST /auth/contacts/{contact}/code";
	const confirm = "POST /auth/contacts/{contact}/confirm";

	test("202, 200, 400, 404, 409 and 429 match the document", async () => {
		const services = await startContactServices(shop.db);
		const app = createApp({
			db: shop.db,
			logger: silentLogger,
			...services.senders,
		});
		try {
			const unlinked = await post("/auth/contacts/phone/code", {}, app);
			expectDescribed(unlinked, requestCode, 409);
			const sent = await post("/auth/contacts/email/code", {}, app);
			expectDescribed(sent, requestCode, 202);
			const repeated = await post("/auth/contacts/email/code", {}, app);
			expectDescribed(repeated, requestCode, 429);
			const unknown = await post("/auth/contacts/address/code", {}, app);
			expectDescribed(unknown, requestCode, 404);

			const code = emailCode(services.emails.at(-1));
			const missing = await post("/auth/contacts/email/confirm", {}, app);
			expectDescribed(missing, confirm, 400);
			const wrong = await post(
				"/auth/contacts/email/confirm",
				{ code: "wrong" },
				app,
			);
			expectDescribed(wrong, confirm, 400);
			const confirmed = await post(
				"/auth/contacts/email/confirm",
				{ code },
				app,
			);
			expectDescribed(confirmed, confirm, 200);
		} finally {
			await services.close();
		}
	});

	test("502 matches the document", async () => {
		const mail = await startMailServer(() => {
			throw new Error("Mailbox is full");
		});
		const app = createApp({
			db: shop.db,
			logger: silentLogger,
			sendEmail: mail.sendEmail,
		});
		try {
			const response = await post("/auth/contacts/email/code", {}, app);
			expectDescribed(response, requestCode, 502);
		} finally {
			await mail.close();
		}
	});

	test("503 without the service matches the document", async () => {
		const response = await post("/auth/contacts/email/code");

		expectDescribed(response, requestCode, 503);
	});
});
