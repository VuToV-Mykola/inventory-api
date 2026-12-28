import type { IRouter } from "express";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createApp } from "../../app.js";
import {
	type DatabaseConnection,
	openDatabase,
} from "../../shared/db/database.js";
import { describedOperations } from "../../shared/testing/api-document.js";
import { silentLogger } from "../../shared/testing/test-app.js";

let connection: DatabaseConnection;

beforeEach(() => {
	connection = openDatabase("data/test/documentation-operations.db");
});

afterEach(() => {
	connection.close();
});

// Читає внутрішній список маршрутів Express: через HTTP його не отримати.
// Префікс вкладеного роутера не враховує, бо застосунок таких не має
function operationsOf(router: Pick<IRouter, "stack">): string[] {
	return router.stack.flatMap(({ route, handle }) => {
		if (route) {
			const path = route.path.replaceAll(/:(\w+)/g, "{$1}");
			// Маршрут має запис для кожного обробника, тому методи повторюються
			const methods = new Set(route.stack.map(({ method }) => method));
			return [...methods].map((method) => `${method.toUpperCase()} ${path}`);
		}
		return "stack" in handle ? operationsOf(handle as IRouter) : [];
	});
}

// Адреси самої документації: єдині операції, яких немає в описі
const documentationOperations = [
	"GET /openapi.json",
	"GET /docs/index.html",
	"GET /docs/",
];

test("the document and the application have the same operations", () => {
	const app = createApp({ db: connection.db, logger: silentLogger });

	const operations = operationsOf(app.router).filter(
		(operation) => !documentationOperations.includes(operation),
	);

	expect([...describedOperations.keys()].sort()).toEqual(operations.sort());
});
