import Sqlite from "better-sqlite3";
import { asc, count, eq } from "drizzle-orm";
import type { Database } from "../../shared/db/database.js";
import { isActive } from "../employees/employees.js";
import { type NewProduct, normalizeText } from "./product-input.js";
import { type Product, products } from "./schema.js";

export function addProduct(
	db: Database,
	{ employeeId, product }: { employeeId: number; product: NewProduct },
) {
	try {
		return db.transaction(
			(tx) => {
				// Стоїть перед записом: деактивований працівник не має дізнатися, які назви зайняті
				if (!isActive(tx, employeeId)) {
					return { ok: false, reason: "employee is deactivated" } as const;
				}

				const added = tx
					.insert(products)
					.values({ ...product, normalizedName: normalizeText(product.name) })
					.returning()
					.get();
				return { ok: true, product: added } as const;
			},
			// Блокує запис від початку, а не після читання працівника
			{ behavior: "immediate" },
		);
	} catch (error) {
		// Не перевіряємо заздалегідь: два одночасні додавання розрізняє лише база.
		// Інших унікальних полів, крім назви, товар не має
		if (
			error instanceof Sqlite.SqliteError &&
			error.code === "SQLITE_CONSTRAINT_UNIQUE"
		) {
			return { ok: false, reason: "taken name" } as const;
		}
		throw error;
	}
}

export function listProducts(
	db: Database,
	{ page, limit }: { page: number; limit: number },
) {
	return {
		products: db
			.select()
			.from(products)
			.orderBy(asc(products.id))
			.limit(limit)
			.offset((page - 1) * limit)
			.all(),
		total: db.select({ total: count() }).from(products).get()?.total ?? 0,
	};
}

export function findProduct(db: Pick<Database, "select">, id: number) {
	return db.select().from(products).where(eq(products.id, id)).get();
}

// Поля перелічено явно, щоб нормалізована назва не потрапила у відповідь
export function toProductResponse(product: Product) {
	return {
		id: product.id,
		// Обчислюється з id і не зберігається
		sku: `P-${String(product.id).padStart(6, "0")}`,
		name: product.name,
		unit: product.unit,
		// Архівування і рухів ще немає
		archived: false,
		stock: 0,
	};
}
