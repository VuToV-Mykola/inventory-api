import type { Employee } from "../employees/schema.js";
import type { ContactType } from "./schema.js";

export const confirmedAtFields = {
	email: "emailConfirmedAt",
	phone: "phoneConfirmedAt",
} as const;

export function isConfirmed(employee: Employee, contact: ContactType) {
	return employee[confirmedAtFields[contact]] !== null;
}
