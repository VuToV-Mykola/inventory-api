import Sqlite from "better-sqlite3";
import {
	and,
	asc,
	count,
	eq,
	isNotNull,
	isNull,
	ne,
	or,
	sql,
} from "drizzle-orm";
import type { Database } from "../../shared/db/database.js";
import { isActive } from "../employees/employees.js";
import { fromThousandths, hasMovements, stockLevels } from "./movements.js";
import {
	type NewProduct,
	normalizeText,
	type ProductChange,
	type ProductQuery,
} from "./product-input.js";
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
				return {
					ok: true,
					product: { ...added, stockThousandths: 0 },
				} as const;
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

// SKU обчислюється з id і не зберігається. Довший id не обрізається
const skuPrefix = "P-";
const skuDigits = 6;

function skuOf({ id }: Product) {
	return skuPrefix + String(id).padStart(skuDigits, "0");
}

// Той самий SKU для пошуку в базі: малими літерами, як і нормалізований текст
const searchableSku = sql`${skuPrefix.toLowerCase()} || printf(${`%0${skuDigits}d`}, ${products.id})`;

// Текст уже нормалізовано. Не LIKE: для нього % і _ є шаблонами
function contains(text: string) {
	return or(
		sql`instr(${products.normalizedName}, ${text}) > 0`,
		sql`instr(${searchableSku}, ${text}) > 0`,
	);
}

function withStock(db: Pick<Database, "select">, found: Product[]) {
	const levels = stockLevels(
		db,
		found.map(({ id }) => id),
	);
	return found.map((product) => ({
		...product,
		stockThousandths: levels.get(product.id) ?? 0,
	}));
}

export function listProducts(
	db: Database,
	{ page, limit, archived, search }: ProductQuery,
) {
	const matches = and(
		archived ? isNotNull(products.archivedAt) : isNull(products.archivedAt),
		search === "" ? undefined : contains(search),
	);
	const found = db
		.select()
		.from(products)
		.where(matches)
		.orderBy(asc(products.id))
		.limit(limit)
		.offset((page - 1) * limit)
		.all();
	return {
		products: withStock(db, found),
		total:
			db.select({ total: count() }).from(products).where(matches).get()
				?.total ?? 0,
	};
}

export function findProduct(db: Pick<Database, "select">, id: number) {
	const found = db.select().from(products).where(eq(products.id, id)).all();
	return withStock(db, found)[0];
}

export const takenNameMessage = "Already taken";

function isNameTaken(
	db: Pick<Database, "select">,
	normalizedName: string,
	exceptId: number,
) {
	return (
		db
			.select({ id: products.id })
			.from(products)
			.where(
				and(
					eq(products.normalizedName, normalizedName),
					ne(products.id, exceptId),
				),
			)
			.get() !== undefined
	);
}

// Дія працівника з одним товаром
interface ProductAction {
	id: number;
	employeeId: number;
}

export function changeProduct(
	db: Database,
	{
		id,
		employeeId,
		change: { name, unit },
	}: ProductAction & { change: ProductChange },
) {
	return db.transaction(
		(tx) => {
			if (!isActive(tx, employeeId)) {
				return { ok: false, reason: "employee is deactivated" } as const;
			}

			const product = findProduct(tx, id);
			if (!product) return { ok: false, reason: "unknown product" } as const;

			const normalizedName =
				name === undefined ? product.normalizedName : normalizeText(name);
			const fields: Record<string, string> = {};
			// Запис уже заблоковано, тому до зміни назву не займуть і рух не додадуть
			if (isNameTaken(tx, normalizedName, id)) fields.name = takenNameMessage;
			if (unit !== undefined && unit !== product.unit && hasMovements(tx, id)) {
				fields.unit = "Cannot be changed after the first movement";
			}
			if (Object.keys(fields).length > 0) {
				return { ok: false, reason: "refused fields", fields } as const;
			}

			const changed = tx
				.update(products)
				.set({
					name: name ?? product.name,
					normalizedName,
					unit: unit ?? product.unit,
				})
				.where(eq(products.id, id))
				.returning()
				.get();
			return {
				ok: true,
				product: { ...changed, stockThousandths: product.stockThousandths },
			} as const;
		},
		// Блокує запис від початку, а не після читання працівника
		{ behavior: "immediate" },
	);
}

export function archiveProduct(
	db: Database,
	{ id, employeeId }: ProductAction,
) {
	return db.transaction(
		(tx) => {
			if (!isActive(tx, employeeId)) {
				return { ok: false, reason: "employee is deactivated" } as const;
			}

			const product = findProduct(tx, id);
			if (!product) return { ok: false, reason: "unknown product" } as const;
			// Повторне архівування не змінює часу першого
			if (product.archivedAt) return { ok: true, product } as const;
			// Запис уже заблоковано, тому до архівування залишок не зміниться
			if (product.stockThousandths > 0) {
				return { ok: false, reason: "product in stock" } as const;
			}

			const archivedAt = new Date();
			tx.update(products).set({ archivedAt }).where(eq(products.id, id)).run();
			return { ok: true, product: { ...product, archivedAt } } as const;
		},
		// Блокує запис від початку, а не після читання залишку
		{ behavior: "immediate" },
	);
}

export function restoreProduct(
	db: Database,
	{ id, employeeId }: ProductAction,
) {
	return db.transaction(
		(tx) => {
			if (!isActive(tx, employeeId)) {
				return { ok: false, reason: "employee is deactivated" } as const;
			}

			const product = findProduct(tx, id);
			if (!product) return { ok: false, reason: "unknown product" } as const;

			tx.update(products)
				.set({ archivedAt: null })
				.where(eq(products.id, id))
				.run();
			return { ok: true, product: { ...product, archivedAt: null } } as const;
		},
		{ behavior: "immediate" },
	);
}

// Поля перелічено явно, щоб нормалізована назва не потрапила у відповідь
export function toProductResponse(
	product: Product & { stockThousandths: number },
) {
	return {
		id: product.id,
		sku: skuOf(product),
		name: product.name,
		unit: product.unit,
		archived: product.archivedAt !== null,
		stock: fromThousandths(product.stockThousandths),
	};
}
