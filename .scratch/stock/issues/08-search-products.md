# 08: Search products

**What to build:** Every employee finds a product by part of its name or SKU, without looking through all pages. See "Lists" in the [spec](../spec.md).

**Blocked by:** 07 (Archive and restore products)

**Status:** ready-for-agent

- [ ] `GET /products?search=` returns products whose name or SKU contains the text
- [ ] Letter case, extra spaces and Unicode form do not matter, in Cyrillic as well as in Latin
- [ ] The text is one phrase: its words must stand together in the same order
- [ ] A part of the SKU works, for example `000012` or `p-000012`
- [ ] `%` and `_` are ordinary characters
- [ ] An empty search, or one with only spaces, does not filter
- [ ] A search longer than 200 characters responds 400 and names `search`
- [ ] Search works together with `archived`, `page` and `limit`, and `total` counts only the products found
- [ ] No results respond 200 with an empty list
- [ ] The README describes the search
- [ ] Tests cover this behavior over the HTTP API only
