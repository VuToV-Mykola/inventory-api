import { z } from "zod";
import { pageQuerySchema } from "../../shared/http/request-rules.js";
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

export const productChangeSchema = newProductSchema
	.partial()
	.superRefine(({ name, unit }, context) => {
		if (name !== undefined || unit !== undefined) return;
		for (const field of ["name", "unit"]) {
			context.addIssue({
				code: "custom",
				path: [field],
				message: "Name or unit is required",
			});
		}
	});

export const productQuerySchema = pageQuerySchema.extend({
	// Не z.coerce.boolean(): він перетворює "false" на true
	archived: z
		.enum(["true", "false"], "Must be true or false")
		.default("false")
		.transform((value) => value === "true"),
	// Порожній текст означає, що пошуку немає
	search: z
		.string("Must be one text")
		.trim()
		.max(200, "Must have at most 200 characters")
		.transform(normalizeText)
		.default(""),
});

// Дані, які вже пройшли перевірку
export type NewProduct = z.output<typeof newProductSchema>;
export type ProductChange = z.output<typeof productChangeSchema>;
export type ProductQuery = z.output<typeof productQuerySchema>;
