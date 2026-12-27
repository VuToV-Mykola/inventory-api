import { z } from "zod";

export const keyHeader = "Idempotency-Key";

const quantityMessage = "Must be a number greater than 0 and at most 1000000";

export const newMovementSchema = z.object({
	quantity: z
		.number(quantityMessage)
		.positive(quantityMessage)
		.max(1_000_000, quantityMessage),
	comment: z
		.string("Must be text")
		.trim()
		.max(500, "Must have at most 500 characters")
		.optional()
		// Порожній коментар означає те саме, що й відсутній
		.transform((comment) => comment || null),
	// Той самий UUID може надійти в іншому регістрі.
	// Не z.uuid(): він приймає лише UUID стандартних версій
	[keyHeader]: z.guid("Must be a UUID").transform((key) => key.toLowerCase()),
});

// Дані, які вже пройшли перевірку. Кількість ще не звірено з одиницею товару
export type NewMovement = z.output<typeof newMovementSchema>;
