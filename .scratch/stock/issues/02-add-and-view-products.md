# 02: Add and view products

**What to build:** An administrator or a manager adds a product with a name and a unit of measure, and the system assigns its SKU. Every employee sees the products in pages and can open one of them. The stock level of every product is 0, because movements do not exist yet. See "API contract", "Products" and "Lists" in the [spec](../spec.md).

**Blocked by:** 01 (Shared request rules)

**Status:** ready-for-agent

- [ ] `POST /products` responds 201 with `id`, `sku`, `name`, `unit`, `archived: false` and `stock: 0`
- [ ] The SKU is calculated from the id, for example `P-000001`; `sku` in the request has no effect
- [ ] Invalid data responds 400 and names every invalid field: a name of 1 to 200 characters after trimming, and a unit from `piece`, `kilogram`, `litre` and `metre`
- [ ] A name that differs from an existing one only in letter case, extra spaces or Unicode form responds 409 and names `name`, in Cyrillic as well as in Latin
- [ ] The database guarantees unique names: of two simultaneous additions of one name, exactly one succeeds
- [ ] The product keeps the name as entered, only trimmed
- [ ] `GET /products` returns `products`, `page`, `limit` and `total` in the order of addition, under the shared page rules
- [ ] `GET /products/:id` returns the product; an unknown or malformed id responds 404
- [ ] All roles can view products; a worker who adds one receives 403
- [ ] An employee deactivated during the addition receives 401, and nothing is added
- [ ] Requests without a session respond 401, and those without confirmed contacts respond 403
- [ ] The migration is generated and only adds tables
- [ ] The README describes the endpoints and no longer says that there are no stock features
- [ ] Tests cover this behavior over the HTTP API only

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`. The worker in step 5 needs confirmed contacts, so SMTP and Telegram must be configured.

1. As an administrator, add the product `Цукор` in `kilogram`: 201 with an SKU such as `P-000001` and `stock: 0`.
2. Add `ЦУКОР` in `kilogram`, with spaces around the name: 409 that names `name`.
3. Send an empty object: 400 that names `name` and `unit`.
4. Request the list and the product by its id: 200. Request the product `abc`: 404.
5. As a worker, request the list: 200. Add a product: 403.
6. Request the list without a cookie: 401.
