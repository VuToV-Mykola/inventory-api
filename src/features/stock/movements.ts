import { count, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../../shared/db/database.js";
import { isActive } from "../employees/employees.js";
import { employees } from "../employees/schema.js";
import { keyHeader, type NewMovement } from "./movement-input.js";
import { type Movement, movements, type Product, products } from "./schema.js";

// Залишки в тисячних частках. Товару без рухів у результаті немає
export function stockLevels(
	db: Pick<Database, "select">,
	productIds: number[],
) {
	const levels = db
		.select({
			productId: movements.productId,
			thousandths: sql<number>`sum(case ${movements.type} when 'receipt' then ${movements.thousandths} else -${movements.thousandths} end)`,
		})
		.from(movements)
		.where(inArray(movements.productId, productIds))
		.groupBy(movements.productId)
		.all();
	return new Map(
		levels.map(({ productId, thousandths }) => [productId, thousandths]),
	);
}

export function hasMovements(db: Pick<Database, "select">, productId: number) {
	return (
		db
			.select({ id: movements.id })
			.from(movements)
			.where(eq(movements.productId, productId))
			.limit(1)
			.get() !== undefined
	);
}

function quantityError(unit: Product["unit"], quantity: number) {
	if (unit === "piece") {
		return Number.isInteger(quantity) ? undefined : "Must be a whole number";
	}
	// Не остача від quantity * 1000: для 1.005 добуток не цілий.
	// Ділення повертає те саме число лише тоді, коли зайвих знаків не було
	return fromThousandths(toThousandths(quantity)) === quantity
		? undefined
		: "Must have at most 3 decimal places";
}

function toThousandths(quantity: number) {
	return Math.round(quantity * 1000);
}

// Одне ділення дає найближче до десяткового запису число, тому 300 стає саме 0.3
export function fromThousandths(thousandths: number) {
	return thousandths / 1000;
}

// Автор потрібен у відповіді, тому рух завжди читаємо разом із ним
function selectMovements(db: Pick<Database, "select">) {
	return db
		.select({
			movement: movements,
			employee: {
				id: employees.id,
				firstName: employees.firstName,
				lastName: employees.lastName,
			},
		})
		.from(movements)
		.innerJoin(employees, eq(movements.employeeId, employees.id));
}

export function listMovements(
	db: Database,
	productId: number,
	{ page, limit }: { page: number; limit: number },
) {
	const ofProduct = eq(movements.productId, productId);
	return {
		movements: selectMovements(db)
			.where(ofProduct)
			// Не за часом: він може бути однаковим, а id зростає в порядку запису
			.orderBy(desc(movements.id))
			.limit(limit)
			.offset((page - 1) * limit)
			.all(),
		total:
			db.select({ total: count() }).from(movements).where(ofProduct).get()
				?.total ?? 0,
	};
}

interface Recording {
	productId: number;
	employeeId: number;
	type: Movement["type"];
	input: NewMovement;
}

export function recordMovement(
	db: Database,
	{ productId, employeeId, type, input }: Recording,
) {
	const { quantity, comment, [keyHeader]: idempotencyKey } = input;

	return db.transaction(
		(tx) => {
			if (!isActive(tx, employeeId)) {
				return { ok: false, reason: "employee is deactivated" } as const;
			}

			// Стоїть перед перевіркою товару: повтор має вдатися, хоч би як товар змінився.
			// Запис заблоковано, тому другий одночасний запит уже побачить рух першого
			const earlier = selectMovements(tx)
				.where(eq(movements.idempotencyKey, idempotencyKey))
				.get();
			if (earlier) {
				const { movement } = earlier;
				const same =
					movement.employeeId === employeeId &&
					movement.productId === productId &&
					movement.type === type &&
					fromThousandths(movement.thousandths) === quantity &&
					movement.comment === comment;
				return same
					? ({ ok: true, repeated: true, recorded: earlier } as const)
					: ({ ok: false, reason: "used key" } as const);
			}

			const product = tx
				.select()
				.from(products)
				.where(eq(products.id, productId))
				.get();
			if (!product) return { ok: false, reason: "unknown product" } as const;

			const message = quantityError(product.unit, quantity);
			if (message) {
				return { ok: false, reason: "invalid quantity", message } as const;
			}

			if (product.archivedAt) {
				return { ok: false, reason: "archived product" } as const;
			}

			if (type === "issue") {
				// Запис уже заблоковано, тому інша видача не зменшить залишок до запису цієї
				const available = stockLevels(tx, [productId]).get(productId) ?? 0;
				if (toThousandths(quantity) > available) {
					return {
						ok: false,
						reason: "insufficient stock",
						available: fromThousandths(available),
					} as const;
				}
			}

			const { id } = tx
				.insert(movements)
				.values({
					productId,
					type,
					thousandths: toThousandths(quantity),
					comment,
					employeeId,
					createdAt: new Date(),
					idempotencyKey,
				})
				.returning({ id: movements.id })
				.get();
			const recorded = selectMovements(tx).where(eq(movements.id, id)).get();
			if (!recorded) throw new Error("Recorded movement not found");
			return { ok: true, repeated: false, recorded } as const;
		},
		// Блокує запис від початку, а не після першого читання
		{ behavior: "immediate" },
	);
}

export function toMovementResponse({
	movement,
	employee,
}: ReturnType<typeof listMovements>["movements"][number]) {
	return {
		id: movement.id,
		type: movement.type,
		quantity: fromThousandths(movement.thousandths),
		comment: movement.comment,
		createdAt: movement.createdAt.toISOString(),
		employee,
	};
}
