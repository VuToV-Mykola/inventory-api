import { readFileSync } from "node:fs";
import type { Response } from "supertest";
import { expect } from "vitest";
import { parse } from "yaml";
import { z } from "zod";

interface Reference {
	$ref: string;
}

interface DescribedResponse {
	headers?: Record<string, Reference | { required?: boolean }>;
	content?: Record<string, { schema: object }>;
}

interface DescribedOperation {
	responses: Record<string, Reference | DescribedResponse>;
}

interface ApiDocument {
	paths: Record<string, Record<string, DescribedOperation>>;
	components: Record<string, Record<string, object>>;
}

export const apiDocument: ApiDocument = parse(
	readFileSync("docs/openapi.yaml", "utf8"),
);

const methods = ["get", "post", "put", "patch", "delete", "head", "options"];

// Наприклад "POST /auth/login". Параметри адреси записано як в OpenAPI: "GET /products/{id}"
export const describedOperations = new Map<string, DescribedOperation>(
	Object.entries(apiDocument.paths).flatMap(([path, operations]) =>
		Object.entries(operations)
			// Поруч з операціями можуть стояти спільні параметри адреси
			.filter(([method]) => methods.includes(method))
			.map(
				([method, operation]) =>
					[`${method.toUpperCase()} ${path}`, operation] satisfies [
						string,
						DescribedOperation,
					],
			),
	),
);

function resolve<Described extends object>(
	value: Described | Reference,
): Described {
	if (!("$ref" in value)) return value;
	const [, section = "", name = ""] =
		/^#\/components\/(\w+)\/(\w+)$/.exec(value.$ref) ?? [];
	const component = apiDocument.components[section]?.[name];
	if (!component) throw new Error(`Reference not found: ${value.$ref}`);
	return resolve(component as Described | Reference);
}

// z.fromJSONSchema приймає посилання лише на $defs самої схеми, а не на components
function toZod(schema: object) {
	const withDefinitions = JSON.stringify({
		...schema,
		$defs: apiDocument.components.schemas,
	}).replaceAll('"#/components/schemas/', '"#/$defs/');
	return z.fromJSONSchema(JSON.parse(withDefinitions));
}

// Перевіряє, що відповідь має саме цей статус і відповідає опису операції
export function expectDescribed(
	response: Response,
	operation: string,
	status: number,
) {
	const name = `${operation}, ${status}`;
	expect(response.status, name).toBe(status);

	const reference = describedOperations.get(operation)?.responses[status];
	if (!reference) throw new Error(`Not described: ${name}`);
	const { headers = {}, content } = resolve<DescribedResponse>(reference);

	for (const [header, description] of Object.entries(headers)) {
		if (resolve<{ required?: boolean }>(description).required) {
			expect(response.get(header), `${name}, ${header}`).toBeDefined();
		}
	}

	if (!content) {
		expect(response.text, `${name}, body`).toBe("");
		expect(response.type, `${name}, content type`).toBe("");
		return;
	}
	const schema = content[response.type]?.schema;
	if (!schema) throw new Error(`Not described: ${name}, ${response.type}`);
	const result = toZod(schema).safeParse(response.body);
	if (!result.success) {
		throw new Error(
			`Differs from the description: ${name}\n${z.prettifyError(result.error)}`,
		);
	}
}
