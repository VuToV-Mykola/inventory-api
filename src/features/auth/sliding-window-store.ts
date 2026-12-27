import type { Store } from "express-rate-limit";

// Вбудований лічильник express-rate-limit починає новий відлік через windowMs після
// першого запиту, тому на межі двох відліків пропускає майже подвійний ліміт.
// Тут рахуються запити за останні windowMs до поточного моменту
export function createSlidingWindowStore({
	windowMs,
	limit,
}: {
	windowMs: number;
	limit: number;
}): Store {
	// Час кожного прийнятого запиту, від найдавнішого. Не більше limit на ключ
	const accepted = new Map<string, number[]>();

	return {
		localKeys: true,
		increment: (key) => {
			const now = Date.now();
			const recent = (accepted.get(key) ?? []).filter(
				(time) => time + windowMs > now,
			);
			// Відмову не записуємо: інакше повторні спроби відсували б кінець обмеження
			const totalHits = recent.length + 1;
			if (totalHits <= limit) recent.push(now);
			accepted.set(key, recent);
			return {
				totalHits,
				// Тоді найдавніший запит вийде з вікна і звільнить місце
				resetTime: new Date((recent[0] ?? now) + windowMs),
			};
		},
		decrement: (key) => {
			accepted.get(key)?.pop();
		},
		resetKey: (key) => {
			accepted.delete(key);
		},
	};
}
