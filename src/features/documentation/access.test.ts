import request from "supertest";
import { afterEach, beforeEach, expect, test } from "vitest";
import { startStockApp } from "../../shared/testing/stock-app.js";

let shop: Awaited<ReturnType<typeof startStockApp>>;

beforeEach(async () => {
	shop = await startStockApp("documentation-access");
});

afterEach(() => shop.close());

function get(path: string, cookie: string) {
	return request(shop.app).get(path).set("Cookie", cookie);
}

test.each([
	"/docs",
	"/docs/",
	"/docs/index.html",
	"/docs/swagger-ui.css",
	"/docs/swagger-ui-bundle.js",
	"/docs/swagger-ui-init.js",
	"/openapi.json",
])("%s responds 401 without a session", async (path) => {
	const response = await request(shop.app).get(path);

	expect(response.status).toBe(401);
	expect(response.body).toEqual({ error: { message: "Unauthorized" } });
});

test.each(["administrator", "manager", "worker"])(
	"the documentation opens to the role %s",
	async (role) => {
		const cookie =
			role === "administrator"
				? shop.administratorCookie
				: await shop.register("petro", role);

		const redirect = await get("/docs", cookie);
		expect(redirect.status).toBe(301);
		expect(redirect.get("Location")).toBe("/docs/");

		const page = await get("/docs/", cookie);
		expect(page.status).toBe(200);
		expect(page.type).toBe("text/html");
		expect(page.text).toContain('id="swagger-ui"');

		const document = await get("/openapi.json", cookie);
		expect(document.status).toBe(200);
		expect(document.type).toBe("application/json");
		expect(document.body.openapi).toMatch(/^3\.1\./);
	},
);

test("the documentation closes when the session ends", async () => {
	const cookie = await shop.register("petro", "worker");
	expect((await get("/openapi.json", cookie)).status).toBe(200);

	await request(shop.app).post("/auth/logout").set("Cookie", cookie);

	for (const path of ["/docs/", "/docs/swagger-ui.css", "/openapi.json"]) {
		expect((await get(path, cookie)).status).toBe(401);
	}
});

test("a reset code without a session does not open the documentation", async () => {
	await shop.register("petro", "worker");
	const { code } = await shop.post(
		"/employees/2/password-reset",
		shop.administratorCookie,
		{},
	);

	for (const path of ["/docs", "/docs/", "/openapi.json"]) {
		const response = await request(shop.app)
			.get(path)
			.set("Authorization", `Bearer ${code}`);
		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: { message: "Unauthorized" } });
	}

	// Код справжній: відмова не через те, що він не діє
	const reset = await request(shop.app)
		.post("/auth/password-reset/confirm")
		.set("Authorization", `Bearer ${code}`)
		.send({ newPassword: "a brand new passphrase" });
	expect(reset.status).toBe(204);
});

test("the page loads the description only from this server", async () => {
	const script = await get(
		"/docs/swagger-ui-init.js",
		shop.administratorCookie,
	);

	expect(script.status).toBe(200);
	expect(script.text).toContain('"swaggerUrl": "/openapi.json"');
	expect(script.text).toContain('"validatorUrl": null');
	expect(script.text).not.toContain('"swaggerDoc"');
});

// Пакет має і власну сторінку з цією адресою: вона завантажує чужий опис з інтернету
test("the page of the package itself is not served", async () => {
	const page = await get("/docs/", shop.administratorCookie);

	const index = await get("/docs/index.html", shop.administratorCookie);

	expect(index.status).toBe(200);
	expect(index.text).toBe(page.text);
});

test("an unknown address below /docs responds 404", async () => {
	const response = await get("/docs/unknown", shop.administratorCookie);

	expect(response.status).toBe(404);
	expect(response.body).toEqual({ error: { message: "Not found" } });
});
