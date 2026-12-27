import { sql } from "drizzle-orm";
import { Router } from "express";
import type { Logger } from "pino";
import type { Database } from "../../shared/db/database.js";

export function createHealthRouter(db: Database, logger: Logger) {
	const router = Router();

	router.get("/health", (_req, res) => {
		try {
			db.get(sql`select 1`);
			res.json({ status: "ok" });
		} catch (error) {
			// Причину бачить лише лог: відповідь не розкриває внутрішню будову
			logger.error({ err: error }, "Health check failed");
			res.status(503).json({ status: "error" });
		}
	});

	return router;
}
