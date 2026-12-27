import { json, Router } from "express";
import type { Database } from "../../shared/db/database.js";
import { HttpError, invalidRequest } from "../../shared/http/errors.js";
import { pageQuerySchema, parseId } from "../../shared/http/request-rules.js";
import { requireRole } from "../auth/role-check.js";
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

function productNotFound() {
	return new HttpError(404, "Product not found");
}

type RefusedChange = Extract<
	ReturnType<typeof changeProduct | typeof archiveProduct>,
	{ ok: false }
>;

function changeError(refusal: RefusedChange) {
	switch (refusal.reason) {
		case "employee is deactivated":
			return new HttpError(401, "Unauthorized");
		case "unknown product":
			return productNotFound();
		case "refused fields":
			return new HttpError(409, "Product cannot be changed", refusal.fields);
		case "product in stock":
			return new HttpError(409, "Product is still in stock");
	}
}

type RefusedRecording = Extract<
	ReturnType<typeof recordMovement>,
	{ ok: false }
>;

function movementError(refusal: RefusedRecording) {
	switch (refusal.reason) {
		case "employee is deactivated":
			return new HttpError(401, "Unauthorized");
		case "unknown product":
			return productNotFound();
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

	router.post(
		"/products",
		requireRole("administrator", "manager"),
		json(),
		(req, res) => {
			const body = newProductSchema.safeParse(req.body ?? {});
			if (!body.success) throw invalidRequest(body.error);

			const addition = addProduct(db, {
				employeeId: res.locals.employee.id,
				product: body.data,
			});
			if (!addition.ok) {
				throw addition.reason === "taken name"
					? new HttpError(409, "Product already exists", {
							name: takenNameMessage,
						})
					: new HttpError(401, "Unauthorized");
			}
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
		(req, res) => {
			const id = parseId(req.params.id, productNotFound);
			const body = productChangeSchema.safeParse(req.body ?? {});
			if (!body.success) throw invalidRequest(body.error);

			const change = changeProduct(db, {
				id,
				employeeId: res.locals.employee.id,
				change: body.data,
			});
			if (!change.ok) throw changeError(change);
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
				if (!result.ok) throw changeError(result);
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
				if (!recording.ok) throw movementError(recording);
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
