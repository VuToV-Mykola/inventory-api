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
			return route.stack.map(({ method }) => `${method.toUpperCase()} ${path}`);
		}
		return "stack" in handle ? operationsOf(handle as IRouter) : [];
	});
}

test("the document describes only operations that the application has", () => {
	const app = createApp({ db: connection.db, logger: silentLogger });
	const operations = operationsOf(app.router);

	const invented = [...describedOperations.keys()].filter(
		(operation) => !operations.includes(operation),
	);

	expect(describedOperations.size).toBeGreaterThan(0);
	expect(invented).toEqual([]);
});
