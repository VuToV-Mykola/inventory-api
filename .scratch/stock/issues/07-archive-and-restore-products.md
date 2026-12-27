# 07: Archive and restore products

**What to build:** An administrator or a manager archives a product that the shop no longer trades in, and it leaves the usual list with its history intact. They can find it among the archived products and restore it. See "Archiving and restoration" and "Lists" in the [spec](../spec.md).

**Blocked by:** 04 (Record issues), 05 (Movement history), 06 (Correct products)

**Status:** ready-for-agent

- [ ] `POST /products/:id/archive` responds 200 with `archived: true`
- [ ] Archiving with a stock level above 0 responds 409, and nothing changes
- [ ] The check of the stock level and the archiving happen in one transaction that locks writing from the start
- [ ] `POST /products/:id/restore` responds 200 with `archived: false`, and the product has the same SKU and history
- [ ] Repeating either action responds 200 and changes nothing, including the time of archiving
- [ ] `GET /products` shows only products that are not archived, `?archived=true` only archived ones, and `?archived=false` works like the default; any other value responds 400
- [ ] `total` and the pages follow the filter
- [ ] `GET /products/:id` and the history work for an archived product
- [ ] A receipt or an issue of an archived product responds 409; after restoration it succeeds
- [ ] A repeat of a movement recorded before archiving still responds 200 with that movement
- [ ] The name of an archived product stays taken, for addition and for correction
- [ ] An archived product can be corrected under the same rules as any other
- [ ] A worker receives 403 for both actions, and an unknown or malformed id responds 404
- [ ] An employee deactivated during either action receives 401, and nothing changes
- [ ] The migration for the time of archiving is generated and keeps existing products, which are not archived after it
- [ ] The README describes archiving, restoration and the filter
- [ ] Tests cover this behavior over the HTTP API, and look into the database only for the time of archiving

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`. A manager and a worker need confirmed contacts, so SMTP and Telegram must be configured. Every movement request needs an `Idempotency-Key` header with a new UUID, unless the step says otherwise.

1. As a manager, archive a product with a stock level above 0: 409.
2. Issue the whole stock level and archive the product: 200 with `archived: true`. Repeat: 200.
3. Request `GET /products`: the product is absent. Request `GET /products?archived=true`: it is present.
4. Record a receipt of the archived product: 409. Add a product with its name: 409.
5. Restore the product: 200 with `archived: false` and the same `sku`. Its history is the same.
6. Request `GET /products?archived=yes`: 400.
