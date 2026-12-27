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
