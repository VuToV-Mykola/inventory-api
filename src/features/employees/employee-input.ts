import { z } from "zod";
import { contactTypes } from "../auth/schema.js";
import { employees } from "./schema.js";

const name = z
	.string("Required")
	.trim()
	.min(1, "Must not be empty")
	.max(100, "Must have at most 100 characters");

// E.164: код країни і номер, разом не більше 15 цифр
const phonePattern = /^\+[1-9]\d{7,14}$/;

function normalizePhone(value: string) {
	return value.replace(/[\s()-]/g, "");
}

// Формати username, email і телефону не перетинаються, тож логін однозначний
export function normalizeLogin(login: string) {
	const phone = normalizePhone(login);
	// Дефіс прибираємо лише з телефону: у username та email він значущий
	return phonePattern.test(phone) ? phone : login.trim().toLowerCase();
}

export const employeeInputSchema = z.object({
	firstName: name,
	lastName: name,
	// Перша літера відрізняє username від телефону, а відсутність @ від email
	username: z
		.string("Required")
		.trim()
		.toLowerCase()
		.regex(
			/^[a-z][a-z0-9._-]{2,31}$/,
			"Must have 3 to 32 characters, start with a Latin letter and contain only Latin letters, digits, dots, underscores and hyphens",
		),
	email: z
		.string("Required")
		.trim()
		.toLowerCase()
		.pipe(z.email("Must be a valid email address")),
	phone: z
		.string("Required")
		.transform(normalizePhone)
		.pipe(
			z
				.string()
				.regex(
					phonePattern,
					"Must be an international number that starts with +, for example +380671234567",
				),
		),
	password: z
		.string("Required")
		.min(12, "Must have at least 12 characters")
		.max(128, "Must have at most 128 characters"),
});

export const registrationSchema = employeeInputSchema.extend({
	role: z.enum(
		employees.role.enumValues,
		"Must be administrator, manager or worker",
	),
});

const correctableFields = employeeInputSchema.omit({ password: true });

export const employeeChangeSchema = correctableFields
	.partial()
	.superRefine((change, context) => {
		// Інших полів тут уже немає: схема їх відкинула
		if (Object.keys(change).length > 0) return;
		for (const field of Object.keys(correctableFields.shape)) {
			context.addIssue({
				code: "custom",
				path: [field],
				message: "At least one field is required",
			});
		}
	});

export const contactChangeSchema = employeeInputSchema
	.pick({ email: true, phone: true })
	.partial()
	.superRefine(({ email, phone }, context) => {
		if (email !== undefined || phone !== undefined) return;
		for (const field of contactTypes) {
			context.addIssue({
				code: "custom",
				path: [field],
				message: "Email or phone is required",
			});
		}
	});

export const passwordChangeSchema = z
	.object({
		currentPassword: z.string("Required").min(1, "Required"),
		newPassword: employeeInputSchema.shape.password,
	})
	.refine(
		({ currentPassword, newPassword }) => newPassword !== currentPassword,
		{
			path: ["newPassword"],
			message: "Must differ from the current password",
		},
	);

export const resetRequestSchema = employeeInputSchema.pick({ email: true });

export const resetConfirmationSchema = z.object({
	token: z.string("Required").min(1, "Required"),
	newPassword: employeeInputSchema.shape.password,
});

export type EmployeeInput = z.input<typeof employeeInputSchema>;

// Дані, які вже пройшли перевірку і нормалізацію
export type Registration = z.output<typeof registrationSchema>;
export type EmployeeChange = z.output<typeof employeeChangeSchema>;
