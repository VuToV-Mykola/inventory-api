import { readFileSync } from "node:fs";
import { Router } from "express";
import swaggerUi from "swagger-ui-express";
import { parse } from "yaml";

// Від цього файла, а не від робочої теки: src і dist лежать поруч із docs
const documentUrl = new URL("../../../docs/openapi.yaml", import.meta.url);

const pageOptions = {
	swaggerUrl: "/openapi.json",
	// Інакше сторінка може надіслати адресу опису на validator.swagger.io
	swaggerOptions: { validatorUrl: null },
};

// Без опису або з помилкою в YAML кидає помилку, тому сервер не запускається
export function createDocumentationRouter() {
	const document: unknown = parse(readFileSync(documentUrl, "utf8"));
	const page = swaggerUi.setup(undefined, pageOptions);
	const router = Router();

	router.get("/openapi.json", (_req, res) => {
		res.json(document);
	});

	// Раніше за файли пакета: його власна index.html завантажує чужий опис з інтернету
	router.get("/docs/index.html", page);
	// Також переспрямовує /docs на /docs/
	router.use("/docs", swaggerUi.serveFiles(undefined, pageOptions));
	router.get("/docs/", page);

	return router;
}
