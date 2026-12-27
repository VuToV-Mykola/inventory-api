# 03: Record receipts

**What to build:** A manager or a worker records a receipt of a product, and its stock level grows. A request repeated after a lost connection does not record the receipt twice. See "Movements", "Repeated requests" and "Data model" in the [spec](../spec.md), and ADR 0002.

**Blocked by:** 02 (Add and view products)

**Status:** ready-for-agent

- [ ] `POST /products/:id/receipts` responds 201 with `id`, `type: "receipt"`, `quantity`, `comment`, `createdAt` and `employee` with only `id`, `firstName` and `lastName`
- [ ] The product list and the single product show the new stock level, calculated from movements and not stored
- [ ] `quantity` is a JSON number greater than 0 and at most 1,000,000; an invalid one responds 400 and names `quantity`
- [ ] `piece` accepts only whole quantities, and the other units at most 3 decimal places; the value is never rounded silently
- [ ] Sums are exact: receipts of 0.1 and 0.2 give 0.3, and 1.005 is accepted
- [ ] `comment` is optional, with at most 500 characters after trimming; an empty one is returned as `null`
- [ ] The author comes from the session and the time from the server; values for them in the request have no effect
- [ ] A missing or malformed `Idempotency-Key` responds 400 and names the header; a UUID is accepted in any letter case
- [ ] A repeat with the same key, author, product, type, quantity and comment responds 200 with the movement already recorded
- [ ] The same key with a different author, product, quantity or comment responds 409, and nothing is recorded
- [ ] Two simultaneous requests with one key record one movement
- [ ] A refused request does not use up its key
- [ ] An administrator receives 403, and an unknown or malformed product id responds 404
- [ ] An employee deactivated during the request receives 401, and nothing is recorded
- [ ] The table can hold both types of movement, and the README describes receipts and `Idempotency-Key`
- [ ] Tests cover this behavior over the HTTP API only

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`. A manager and a worker need confirmed contacts, so SMTP and Telegram must be configured. Every movement request needs an `Idempotency-Key` header with a new UUID, unless the step says otherwise.

1. As a worker, record a receipt of 0.1 of a product in `kilogram`, then one of 0.2: 201 for both. Request the product: `stock` is 0.3.
2. Repeat the last request with the same key: 200 with the same movement. The stock level is still 0.3.
3. Send the same key with another quantity: 409.
4. Send a receipt without the key: 400 that names `Idempotency-Key`.
5. Record a receipt of 1.5 of a product in `piece`: 400 that names `quantity`.
6. Record a receipt as an administrator: 403.
