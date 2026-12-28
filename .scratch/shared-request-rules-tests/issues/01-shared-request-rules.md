# 01: Shared request rules

**What to build:** The shared rules for `page`, `limit` and `id` have their own test, so a broken rule is found where it is defined and not only through the endpoints of each domain. Nothing changes for a client. See the [spec](../spec.md).

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] Without parameters, `page` is 1 and `limit` is 20.
- [ ] The smallest and largest accepted values of `page`, `limit` and `id` become numbers.
- [ ] Zero, negative, fractional, empty and text values, `1e2`, `0x10`, a leading zero and values above the maximum are refused for `page`, `limit` and `id`.
- [ ] A refusal names each invalid parameter with its message, also when both are invalid.
- [ ] An invalid or missing `id` gives the "not found" error that the caller supplied.
- [ ] The test fails when a rule is broken temporarily.
- [ ] The shared rules and the existing tests have not changed.
- [ ] The commit message is `test: cover the shared request rules (01-shared-request-rules)`.
- [ ] Lint, type check, tests and build pass.
