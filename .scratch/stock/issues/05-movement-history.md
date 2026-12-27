# 05: Movement history

**What to build:** Every employee opens the history of a product and sees what changed its stock level, when, by how much and who recorded it. See "API contract" and "Lists" in the [spec](../spec.md).

**Blocked by:** 04 (Record issues)

**Status:** ready-for-agent

- [ ] `GET /products/:id/movements` returns `movements`, `page`, `limit` and `total` under the shared page rules
- [ ] The history shows both receipts and issues, each with its `type`
- [ ] Movements are newest first, in the order of recording, even when their times are equal
- [ ] Each movement has the same form as in the response to its recording
- [ ] Only movements of the requested product are shown; a product without movements returns an empty list
- [ ] The author has only `id`, `firstName` and `lastName`, with no contacts
- [ ] Movements of an employee deactivated later keep their author
- [ ] All roles can view the history
- [ ] An unknown or malformed product id responds 404
- [ ] No endpoint changes or deletes a movement
- [ ] The README describes the history
- [ ] Tests cover this behavior over the HTTP API only

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`. A manager and a worker need confirmed contacts, so SMTP and Telegram must be configured. Every movement request needs an `Idempotency-Key` header with a new UUID, unless the step says otherwise.

1. As a worker, record a receipt and an issue of one product. Request `GET /products/:id/movements`: 200, the issue comes first, and each author has only `id`, `firstName` and `lastName`.
2. Request it with `?limit=1&page=2`: 200 with the receipt only and `total: 2`.
3. Request the history of a product without movements: 200 with an empty list.
4. Request the history of the product `abc`: 404.
5. Send `DELETE /products/:id/movements`: 404.
