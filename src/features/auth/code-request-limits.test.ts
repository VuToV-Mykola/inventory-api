import { afterEach, expect, test, vi } from "vitest";
import { createCodeRequestCounter } from "./code-request-limits.js";

afterEach(() => {
	vi.useRealTimers();
});

function setTime(time: string) {
	vi.useFakeTimers({ toFake: ["Date"], now: new Date(time) });
}

test("requests outside HTTP are limited to 1 per minute and 5 per hour for each key", () => {
	const refusal = createCodeRequestCounter();

	setTime("2026-03-01T10:00:00Z");
	expect(refusal("olena")).toBeUndefined();
	expect(refusal("olena")).toBe("minute limit");
	expect(refusal("petro")).toBeUndefined();

	// Відмови за хвилинним лімітом не витрачають годинний
	for (const minute of ["01", "02", "03", "04"]) {
		setTime(`2026-03-01T10:${minute}:00Z`);
		expect(refusal("olena")).toBeUndefined();
	}
	setTime("2026-03-01T10:59:59Z");
	expect(refusal("olena")).toBe("hour limit");
	setTime("2026-03-01T11:00:59Z");
	expect(refusal("olena")).toBeUndefined();
});

test("each counter outside HTTP counts separately", () => {
	const email = createCodeRequestCounter();
	const telegram = createCodeRequestCounter();

	expect(email("olena")).toBeUndefined();
	expect(telegram("olena")).toBeUndefined();
});
