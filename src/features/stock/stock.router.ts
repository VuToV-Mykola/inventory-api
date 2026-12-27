import { json, type RequestHandler, Router } from "express";
import type { Database } from "../../shared/db/database.js";
import { HttpError, invalidRequest } from "../../shared/http/errors.js";
import { pageQuerySchema, parseId } from "../../shared/http/request-rules.js";
import { requireRole } from "../auth/role-check.js";
import { isActive } from "../employees/employees.js";
import { keyHeader, newMovementSchema } from "./movement-input.js";
import {
	listMovements,
	recordMovement,
	toMovementResponse,
} from "./movements.js";
import {
	newProductSchema,
	productChangeSchema,
	productQuerySchema,
} from "./product-input.js";
import {
	addProduct,
	archiveProduct,
	changeProduct,
	findProduct,
	listProducts,
	restoreProduct,
	takenNameMessage,
	toProductResponse,
} from "./products.js";

function unauthorized() {
	return new HttpError(401, "Unauthorized");
}

// Поки надходило тіло запиту, працівника могли деактивувати.
// Без цієї перевірки він отримав би 400 або 404 замість 401
function requireStillActive(db: Database): RequestHandler {
	return (_req, res, next) => {
		if (!isActive(db, res.locals.employee.id)) throw unauthorized();
		next();
	};
}

function productNotFound() {
	return new HttpError(404, "Product not found");
}

type Refusal = Extract<
	ReturnType<
		| typeof addProduct
		| typeof changeProduct
		| typeof archiveProduct
		| typeof restoreProduct
		| typeof recordMovement
	>,
	{ ok: false }
>;

function refusalError(refusal: Refusal) {
	switch (refusal.reason) {
		case "employee is deactivated":
			return unauthorized();
		case "unknown product":
			return productNotFound();
		case "taken name":
			return new HttpError(409, "Product already exists", {
				name: takenNameMessage,
			});
		case "refused fields":
			return new HttpError(409, "Product cannot be changed", refusal.fields);
		case "product in stock":
			return new HttpError(409, "Product is still in stock");
		case "used key":
			return new HttpError(
				409,
				`${keyHeader} was already used for a different movement`,
			);
		case "invalid quantity":
			return new HttpError(400, "Invalid request", {
				quantity: refusal.message,
			});
		case "archived product":
			return new HttpError(409, "Product is archived");
		case "insufficient stock":
			return new HttpError(409, "Not enough in stock", {
				quantity: `Only ${refusal.available} available`,
			});
	}
}

export function createStockRouter(db: Database) {
	const router = Router();
	const stillActive = requireStillActive(db);

	router.post(
		"/products",
		requireRole("administrator", "manager"),
		json(),
		stillActive,
		(req, res) => {
			// Копія, бо тіло може бути масивом: тоді схема не назвала б полів
			const body = newProductSchema.safeParse({ ...req.body });
			if (!body.success) throw invalidRequest(body.error);

			const addition = addProduct(db, {
				employeeId: res.locals.employee.id,
				product: body.data,
			});
			if (!addition.ok) throw refusalError(addition);
			res.status(201).json(toProductResponse(addition.product));
		},
	);

	router.get("/products", (req, res) => {
		const query = productQuerySchema.safeParse(req.query);
		if (!query.success) throw invalidRequest(query.error);

		const { page, limit } = query.data;
		const { products, total } = listProducts(db, query.data);
		res.json({
			products: products.map(toProductResponse),
			page,
			limit,
			total,
		});
	});

	router.get("/products/:id", (req, res) => {
		const product = findProduct(db, parseId(req.params.id, productNotFound));
		if (!product) throw productNotFound();
		res.json(toProductResponse(product));
	});

	router.patch(
		"/products/:id",
		requireRole("administrator", "manager"),
		json(),
		stillActive,
		(req, res) => {
			const id = parseId(req.params.id, productNotFound);
			const body = productChangeSchema.safeParse({ ...req.body });
			if (!body.success) throw invalidRequest(body.error);

			const change = changeProduct(db, {
				id,
				employeeId: res.locals.employee.id,
				change: body.data,
			});
			if (!change.ok) throw refusalError(change);
			res.json(toProductResponse(change.product));
		},
	);

	for (const [action, change] of [
		["archive", archiveProduct],
		["restore", restoreProduct],
	] as const) {
		router.post(
			`/products/:id/${action}`,
			requireRole("administrator", "manager"),
			(req, res) => {
				const result = change(db, {
					id: parseId(req.params.id, productNotFound),
					employeeId: res.locals.employee.id,
				});
				if (!result.ok) throw refusalError(result);
				res.json(toProductResponse(result.product));
			},
		);
	}

	// Правила для обох типів однакові, крім перевірки залишку в recordMovement
	for (const [path, type] of [
		["receipts", "receipt"],
		["issues", "issue"],
	] as const) {
		router.post(
			`/products/:id/${path}`,
			requireRole("manager", "worker"),
			json(),
			stillActive,
			(req, res) => {
				const productId = parseId(req.params.id, productNotFound);
				// Ключ перевіряємо разом із тілом, щоб назвати всі помилки одразу
				const input = newMovementSchema.safeParse({
					...req.body,
					[keyHeader]: req.get(keyHeader),
				});
				if (!input.success) throw invalidRequest(input.error);

				const recording = recordMovement(db, {
					productId,
					employeeId: res.locals.employee.id,
					type,
					input: input.data,
				});
				if (!recording.ok) throw refusalError(recording);
				res
					.status(recording.repeated ? 200 : 201)
					.json(toMovementResponse(recording.recorded));
			},
		);
	}

	router.get("/products/:id/movements", (req, res) => {
		const productId = parseId(req.params.id, productNotFound);
		const query = pageQuerySchema.safeParse(req.query);
		if (!query.success) throw invalidRequest(query.error);
		// Інакше невідомий товар виглядав би як товар без рухів
		if (!findProduct(db, productId)) throw productNotFound();

		const { movements, total } = listMovements(db, productId, query.data);
		res.json({
			movements: movements.map(toMovementResponse),
			...query.data,
			total,
		});
	});

	return router;
}
