import { json, Router } from "express";
import type { Database } from "../../shared/db/database.js";
import { HttpError, invalidRequest } from "../../shared/http/errors.js";
import { pageQuerySchema, parseId } from "../../shared/http/request-rules.js";
import { requireRole } from "../auth/role-check.js";
import { newProductSchema } from "./product-input.js";
import {
	addProduct,
	findProduct,
	listProducts,
	toProductResponse,
} from "./products.js";

function productNotFound() {
	return new HttpError(404, "Product not found");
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
							name: "Already taken",
						})
					: new HttpError(401, "Unauthorized");
			}
			res.status(201).json(toProductResponse(addition.product));
		},
	);

	router.get("/products", (req, res) => {
		const query = pageQuerySchema.safeParse(req.query);
		if (!query.success) throw invalidRequest(query.error);

		const { products, total } = listProducts(db, query.data);
		res.json({
			products: products.map(toProductResponse),
			...query.data,
			total,
		});
	});

	router.get("/products/:id", (req, res) => {
		const product = findProduct(db, parseId(req.params.id, productNotFound));
		if (!product) throw productNotFound();
		res.json(toProductResponse(product));
	});

	return router;
}
