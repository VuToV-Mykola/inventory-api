# 04: Keep the documentation complete

**What to build:** A maintainer who adds or removes an operation without changing the document sees a failing test. The finished document of all 24 operations is valid OpenAPI 3.1 and works in Swagger UI from the first sign-in to a recorded movement.

See `spec.md` in the feature folder for the decisions about tests and the checks outside the test suite.

**Blocked by:** 02 (Describe employees, contacts and password reset), 03 (Describe products and movements).

**Status:** ready-for-agent

- [ ] A test compares the operations of the document and of the application in both directions. The addresses of the documentation are the only explicit exception.
- [ ] The test was seen to fail for an operation removed from the document and for an invented one.
- [ ] The response test covers every success status of all 24 operations and at least one example of each of 400, 401, 403, 404, 409, 429, 502 and 503.
- [ ] The table of operations in `spec.md` agrees with the code, the document and the README. Differences are reported before anything is changed.
- [ ] The Redocly linter, run once from a temporary folder and not added to the project, reports no errors for the document.
- [ ] The README says that a new operation must be added to the document.
- [ ] The whole Chrome check from `spec.md` passes in one run with a temporary database.
- [ ] `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` pass.
