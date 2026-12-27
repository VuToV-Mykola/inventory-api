# 04: Record issues

**What to build:** A manager or a worker records an issue of a product for any reason, and its stock level falls. An issue larger than the stock level is refused, so the stock level is never negative. See "Movements" and "Repeated requests" in the [spec](../spec.md), and ADR 0002.

**Blocked by:** 03 (Record receipts)

**Status:** ready-for-agent

- [ ] `POST /products/:id/issues` responds 201 with a movement of the type `issue`, under the same rules for quantity, comment, author, time, access and `Idempotency-Key` as a receipt
- [ ] The stock level equals receipts minus issues, exactly, for fractional quantities too
- [ ] An issue larger than the stock level responds 409, names `quantity` and gives the available quantity; nothing is recorded
- [ ] An issue of the whole stock level succeeds and leaves 0
- [ ] When there is not enough for both of two simultaneous issues, only one succeeds
- [ ] A repeat of a recorded issue responds 200 with the same movement, even when the stock level is no longer sufficient
- [ ] A key used for a receipt responds 409 for an issue
- [ ] After a refusal for insufficient stock, the same key works once there is enough
- [ ] A mistaken receipt can be corrected with an issue, and a mistaken issue with a receipt
- [ ] The README describes issues and the refusal
- [ ] Tests cover this behavior over the HTTP API only

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`. A manager and a worker need confirmed contacts, so SMTP and Telegram must be configured. Every movement request needs an `Idempotency-Key` header with a new UUID, unless the step says otherwise.

1. As a worker, record a receipt of 5 of a product, then an issue of 2: 201 for both. Request the product: `stock` is 3.
2. Record an issue of 4: 409 that names `quantity` and gives the available 3. The stock level is still 3.
3. Record an issue of 3: 201, and `stock` is 0.
4. Repeat the issue of 3 with the same key: 200 with the same movement.
