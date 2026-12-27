import { rm } from "node:fs/promises";

// Очищаємо перед запуском, а не після: базу невдалого тесту можна дослідити
export default async function setup() {
	// На exFAT тека інколи ще не порожня, коли її видаляють (ENOTEMPTY), тому повторюємо.
	// Не rmSync: у Node 22 він не повторює спробу після цієї помилки
	await rm("data/test", { recursive: true, force: true, maxRetries: 10 });
}
