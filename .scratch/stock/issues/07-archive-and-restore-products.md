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
