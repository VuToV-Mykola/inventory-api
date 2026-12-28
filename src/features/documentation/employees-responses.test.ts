import request from "supertest";
import { afterEach, beforeEach, describe, test } from "vitest";
import { expectDescribed } from "../../shared/testing/api-document.js";
import { startStockApp } from "../../shared/testing/stock-app.js";
import { password } from "../../shared/testing/test-app.js";

const petroId = 2;
const maria = {
	firstName: "Maria",
	lastName: "Shevchenko",
	username: "maria",
	email: "maria@example.com",
	phone: "+380502223344",
	role: "manager",
	password,
};

let shop: Awaited<ReturnType<typeof startStockApp>>;
let petroCookie: string;

beforeEach(async () => {
	shop = await startStockApp("documentation-employees");
	petroCookie = await shop.register("petro", "worker");
});

afterEach(() => shop.close());

function send(
	method: "get" | "post" | "patch",
	path: string,
	body?: object,
	cookie = shop.administratorCookie,
) {
	return request(shop.app)[method](path).set("Cookie", cookie).send(body);
}

describe("POST /employees", () => {
	test("201, 400, 403 and 409 match the document", async () => {
		const operation = "POST /employees";

		const registered = await send("post", "/employees", maria);
		expectDescribed(registered, operation, 201);
		const invalid = await send("post", "/employees", {});
		expectDescribed(invalid, operation, 400);
		const wrongRole = await send("post", "/employees", maria, petroCookie);
		expectDescribed(wrongRole, operation, 403);
		const taken = await send("post", "/employees", maria);
		expectDescribed(taken, operation, 409);
	});
});

describe("GET /employees", () => {
	test("200 and 400 match the document", async () => {
		const page = await send("get", "/employees");
		expectDescribed(page, "GET /employees", 200);
		const invalid = await send("get", "/employees?limit=101");
		expectDescribed(invalid, "GET /employees", 400);
	});
});

describe("PATCH /employees/{id}", () => {
	test("200, 400, 404 and 409 match the document", async () => {
		const operation = "PATCH /employees/{id}";
		const change = { firstName: "Pavlo", email: "new@example.com" };

		const changed = await send("patch", `/employees/${petroId}`, change);
		expectDescribed(changed, operation, 200);
		const empty = await send("patch", `/employees/${petroId}`, {});
		expectDescribed(empty, operation, 400);
		const unknown = await send("patch", "/employees/99", change);
		expectDescribed(unknown, operation, 404);
		const ownRole = await send("patch", "/employees/1", { role: "manager" });
		expectDescribed(ownRole, operation, 409);
	});
});

describe("PATCH /employees/{id}/contacts", () => {
	test("200 and 409 match the document", async () => {
		const operation = "PATCH /employees/{id}/contacts";
		const path = `/employees/${petroId}/contacts`;

		const changed = await send("patch", path, { phone: "+380509998877" });
		expectDescribed(changed, operation, 200);
		const taken = await send("patch", path, { email: "olena@example.com" });
		expectDescribed(taken, operation, 409);
	});
});

describe("POST /employees/{id}/deactivate and /activate", () => {
	test("200, 404 and 409 match the document", async () => {
		const deactivate = "POST /employees/{id}/deactivate";
		const activate = "POST /employees/{id}/activate";

		const deactivated = await send("post", `/employees/${petroId}/deactivate`);
		expectDescribed(deactivated, deactivate, 200);
		const ownRecord = await send("post", "/employees/1/deactivate");
		expectDescribed(ownRecord, deactivate, 409);
		const activated = await send("post", `/employees/${petroId}/activate`);
		expectDescribed(activated, activate, 200);
		const unknown = await send("post", "/employees/99/activate");
		expectDescribed(unknown, activate, 404);
	});
});
