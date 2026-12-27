# 06: Correct products

**What to build:** An administrator or a manager corrects the name of a product at any time, and its unit of measure until the first movement. See "Products" in the [spec](../spec.md).

**Blocked by:** 04 (Record issues)

**Status:** ready-for-agent

- [ ] `PATCH /products/:id` takes `name`, `unit` or both, under the same rules as addition, and responds 200 with the product and its stock level
- [ ] A request with neither responds 400 and names both fields
- [ ] A name taken by another product responds 409 and names `name`; a change of only letter case or spaces in the product's own name succeeds
- [ ] A changed unit responds 409 and names `unit` when the product has any movement, even if its stock level is 0
- [ ] Sending the current unit is not a change and succeeds after movements too
- [ ] When one part of the request is refused, nothing changes
- [ ] The SKU stays the same, and `sku` in the request has no effect
- [ ] A worker receives 403, and an unknown or malformed id responds 404
- [ ] An employee deactivated during the request receives 401, and nothing changes
- [ ] The README describes the correction
- [ ] Tests cover this behavior over the HTTP API only

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`. A manager and a worker need confirmed contacts, so SMTP and Telegram must be configured. Every movement request needs an `Idempotency-Key` header with a new UUID, unless the step says otherwise.

1. As a manager, change the name and the unit of a product without movements: 200 with the new values and the same `sku`.
2. Send an empty object: 400 that names `name` and `unit`.
3. Change the name to that of another product: 409 that names `name`.
4. Record a receipt of the product, then send a new name with another unit: 409 that names `unit`. Request the product: the name is the old one.
5. Send the current unit: 200.
6. Change the product as a worker: 403.
