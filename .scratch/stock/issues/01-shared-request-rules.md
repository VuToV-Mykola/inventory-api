# 01: Shared request rules

**What to build:** Nothing changes for a client. The rules that the stock will need as well stop belonging to the employees domain and become shared: the page and limit rules, the parsing of an id in an address, and the check that the acting employee is still active. See "Modules" in the [spec](../spec.md).

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] The page and limit rules exist once, in shared HTTP code, and the employee list uses them
- [ ] The parsing of an id exists once, in shared HTTP code; each domain keeps its own "not found" message
- [ ] The check that the acting employee is active exists once and can be used from another domain inside its transaction
- [ ] All existing tests pass without changes to them
- [ ] No new dependencies, endpoints or tables

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`. The responses are the same as before this ticket.

1. As an administrator, request `GET /employees?page=1&limit=1`: 200 with one employee, `page`, `limit` and `total`.
2. Request `GET /employees?page=0&limit=101`: 400 that names `page` and `limit`.
3. Deactivate the employees `abc` and `99999`: 404 with `Employee not found` for both.
4. Register a second administrator and sign in as them. Deactivate them as the first one, then request the list with their cookie: 401.
