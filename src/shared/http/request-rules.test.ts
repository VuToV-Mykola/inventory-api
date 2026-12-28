import { describe, expect, test } from "vitest";
import { HttpError } from "./errors.js";
import { pageQuerySchema, parseId } from "./request-rules.js";

const pageMessage = "Must be a whole number, 1 or greater";
const limitMessage = "Must be a whole number from 1 to 100";

// Найбільше ціле, яке JavaScript зберігає точно, і наступне за ним
const largest = "9007199254740991";
const tooLarge = "9007199254740992";

// Не додатні цілі, записані не самими цифрами чи з нулем попереду або завеликі
const invalid = [
	"0",
	"-1",
	"1.5",
	"",
	" 1",
	"abc",
	"1e2",
	"0x10",
	"01",
	tooLarge,
];

function refusals(query: Record<string, string>) {
	const { error } = pageQuerySchema.safeParse(query);
	return error?.issues.map(({ path, message }) => [path.join("."), message]);
}

describe("page and limit", () => {
	test("are 1 and 20 by default", () => {
		expect(pageQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
	});

	test.each([
		[
			{ page: "1", limit: "1" },
			{ page: 1, limit: 1 },
		],
		[
			{ page: largest, limit: "100" },
			{ page: 9007199254740991, limit: 100 },
		],
	])("accept %j", (query, expected) => {
		expect(pageQuerySchema.parse(query)).toEqual(expected);
	});

	test.each(invalid)("refuse page %j", (page) => {
		expect(refusals({ page })).toEqual([["page", pageMessage]]);
	});

	test.each([...invalid, "101"])("refuse limit %j", (limit) => {
		expect(refusals({ limit })).toEqual([["limit", limitMessage]]);
	});

	test("are both named when both are invalid", () => {
		expect(refusals({ page: "0", limit: "101" })).toEqual([
			["page", pageMessage],
			["limit", limitMessage],
		]);
	});
});

describe("id", () => {
	const notFound = new HttpError(404, "Product not found");

	test.each([
		["1", 1],
		[largest, 9007199254740991],
	])("%s becomes a number", (value, id) => {
		expect(parseId(value, () => notFound)).toBe(id);
	});

	test.each([...invalid, undefined])(
		"%j gives the error of the caller",
		(value) => {
			expect(() => parseId(value, () => notFound)).toThrow(notFound);
		},
	);
});
