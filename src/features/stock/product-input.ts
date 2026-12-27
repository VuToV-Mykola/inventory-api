import { z } from "zod";
import { products } from "./schema.js";

// Лише для порівняння: товар зберігає назву такою, як її ввели.
// NFC стоїть останнім: ǰ складається в один символ тільки після зміни регістру
export function normalizeText(text: string) {
	return text.trim().replace(/\s+/g, " ").toLowerCase().normalize("NFC");
}

export const newProductSchema = z.object({
	name: z
		.string("Required")
		.trim()
		.min(1, "Must not be empty")
		.max(200, "Must have at most 200 characters"),
	unit: z.enum(
		products.unit.enumValues,
		"Must be piece, kilogram, litre or metre",
	),
});

// Дані, які вже пройшли перевірку
export type NewProduct = z.output<typeof newProductSchema>;
