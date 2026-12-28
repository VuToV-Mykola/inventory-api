# 01: Open the documentation after sign-in

**What to build:** A signed-in employee of any role opens Swagger UI at `/docs`, reads the description of the first five operations and sends a protected request from the page with their own session. The same description is available as JSON at `/openapi.json`. Without a session everything responds 401. The five operations are `GET /health`, `POST /auth/login`, `GET /auth/me`, `POST /auth/logout` and `POST /auth/password`.

See `spec.md` in the feature folder for the statuses of each operation and the decisions about serving, access and tests.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] Without a session, `/docs`, an asset of Swagger UI and `/openapi.json` respond 401 in the common error format.
- [ ] With a session of each role, the page (after its redirect to `/docs/`) and the JSON respond 200. No new environment variable is needed.
- [ ] The document is `docs/openapi.yaml`, in OpenAPI 3.1. Swagger UI loads it from `/openapi.json`, so there is one source.
- [ ] A missing or unparsable document stops the startup. The compiled build serves the same document.
- [ ] Swagger UI does not use the external validator.
- [ ] The five operations are described with parameters, bodies, success responses, errors and response headers. The shared error format and the shared 413, 415 and 500 responses are defined once.
- [ ] The session cookie is described as a security scheme that applies by default. `GET /health` and `POST /auth/login` state that they need no authentication. The description says how the session starts, how long it lasts, what ends it, and that nothing has to be entered in Authorize for it.
- [ ] A test compares real responses with the described schemas: every success status of the five operations, and examples of 400, 401 for a missing session, 429, and 503 of `GET /health`. An undescribed field in a response fails the test.
- [ ] A test fails when the document describes an operation that the application does not have.
- [ ] The README explains how to start the server, sign in for the first time through the browser console and open the documentation. It says that requests from Swagger UI are real, and it mentions the document in the project structure.
- [ ] In Chrome, with a temporary database outside the project: both addresses respond 401 before sign-in, the README instruction works, the page opens without console errors, and `GET /auth/me` sent from it responds 200. The check does not load the developer's environment file.
