# 03: Describe products and movements

**What to build:** An employee reads in Swagger UI how to work with products and movements, and can record a receipt or an issue from the page with their own `Idempotency-Key`. This covers nine operations: the six for products, the two that record a movement, and the history of one product.

See `spec.md` in the feature folder for the statuses and roles of each operation and the decisions about the key.

**Blocked by:** 01 (Open the documentation after sign-in).

**Status:** ready-for-agent

- [ ] The nine operations are described with parameters, limits and defaults, bodies, success responses and errors, including the search, the archive filter and the pages.
- [ ] Every operation that is limited to some roles lists them in its security requirement and names them in its description.
- [ ] The descriptions explain the rules that a schema cannot express: unique names, the unit of measure that is fixed after the first movement, the decimal places that depend on the unit, and the stock level that is never negative.
- [ ] `comment` of a movement is described as text or `null`.
- [ ] `Idempotency-Key` is a required UUID header of receipts and issues, without an example or a default value. The field in Swagger UI starts empty.
- [ ] The description of the key explains how to create one, that each movement needs a new one, and when to send the same one again. It explains the difference between 201, 200 and 409.
- [ ] The response test covers every success status of the nine operations, including 201 and 200 for both types of movement, and an example of 409.
- [ ] In Chrome, with a temporary database: a receipt sent from Swagger UI with a new key responds 201, and the same request again responds 200.
