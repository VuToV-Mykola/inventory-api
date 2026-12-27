import { rmSync } from "node:fs";

// Очищаємо перед запуском, а не після: базу невдалого тесту можна дослідити
export default function setup() {
	rmSync("data/test", { recursive: true, force: true });
}
