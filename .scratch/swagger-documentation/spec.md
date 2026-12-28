# API documentation with Swagger UI

Status: ready-for-agent

## Problem Statement

The API has 24 operations, and only the README describes them, in prose. A person who wants to call an operation has to combine its parameters, body, responses, errors and allowed roles from several sections, and then build the request by hand in another tool. Other tools cannot read the description at all. Nothing detects a description that no longer matches the API.

## Solution

One OpenAPI document describes every existing operation: parameters, request bodies, responses, errors, roles, the session cookie, the reset code and the `Idempotency-Key` header.

A signed-in employee opens Swagger UI at `/docs`, reads the description and sends real requests from the page with their own session. The same description is available as JSON at `/openapi.json`. Without a session both addresses respond 401, like the rest of the API. Tests fail when the document and the API disagree about the operations or the checked responses.

## User Stories

### Access to the documentation

1. As an employee of any role, I want to open Swagger UI after I sign in, so that I can learn what the API offers.
2. As an employee of any role, I want to get the description as JSON from `/openapi.json`, so that I can load it into other tools.
3. As an administrator, I want both addresses to respond 401 without a session, so that strangers cannot read how the shop's API works.
4. As an administrator, I want the scripts and styles of Swagger UI to respond 401 without a session too, so that the protection has no exceptions.
5. As an administrator, I want the documentation to become unavailable when a session ends, so that a deactivated employee loses it together with all other access.
6. As an employee, I want the documentation to work in the same way in development and in production, so that I do not have to configure it.
7. As an employee, I want instructions for the first sign-in in the browser, so that I can open the page although the API has no sign-in page.

### Reading the description

8. As an API consumer, I want to see all 24 operations grouped by topic, so that I can find the one I need.
9. As an API consumer, I want to see every path and query parameter with its type, limits and default, so that I send valid requests.
10. As an API consumer, I want to see every field of a request body, whether it is required and which rules it follows, so that I do not have to guess them from 400 responses.
11. As an API consumer, I want to see every success status with the shape of its body, so that I can process the response.
12. As an API consumer, I want to see which errors each operation can return and why, so that I can handle each of them.
13. As an API consumer, I want one description of the error format, including the optional `fields`, so that I can handle all errors in the same way.
14. As an API consumer, I want to see that `comment` can be `null`, so that my client accepts such a movement.
15. As an API consumer, I want to see which responses have no body, so that I do not try to parse them.
16. As an API consumer, I want to see the 413, 415 and 500 responses where they are possible, so that I am not surprised by errors that come from outside the operation itself.
17. As an API consumer, I want to see the `Retry-After` and rate limit headers of 429 responses, so that I know how long to wait.
18. As an API consumer, I want to see that `GET /health` has its own body for 503, so that I do not expect the common error format there.

### Access rules

19. As an API consumer, I want to see which operations need no session, so that I know what works before sign-in.
20. As an API consumer, I want to see which roles may use each operation, so that I understand a 403 response.
21. As an API consumer, I want to see how the session cookie is obtained, how long it lasts and what ends it, so that I can keep my client signed in.
22. As an API consumer, I want to know that a changed role or an ended session can refuse a request already in progress, so that I handle 401 and 403 for writes.
23. As an employee, I want the Authorize dialog to say that I do not need to enter the session cookie, so that I do not waste time on a value the browser would not send.

### Password reset

24. As an API consumer, I want to see that a password reset is confirmed with a reset code in the `Authorization` header and without a session, so that I do not confuse it with a password change.
25. As an employee who forgot their password, I want to enter the reset code in the Authorize dialog, so that Swagger UI sends it in the right header.
26. As an API consumer, I want to see that a reset code works once and for 15 minutes, and that letter case and hyphens do not matter, so that I can explain a refused code.
27. As an API consumer, I want to see that a reset code opens no other operation and does not start a session, so that I do not try to use it for sign-in.
28. As an API consumer, I want to see that an unusable code responds 401 before the body is checked, so that I look for the problem in the right place.
29. As an administrator, I want to see how to issue a reset code to an employee and that it is shown only once, so that I can help someone who forgot their password.
30. As an administrator, I want the description to remind me to check who is asking before I issue a code, so that I do not give away someone's access.
31. As an API consumer, I want to see that a code can also come by email or in Telegram, and that no operation without a session starts a reset, so that I do not look for one.

### Movements and repeated requests

32. As an API consumer, I want to see that `Idempotency-Key` is required for receipts and issues, so that I do not get 400.
33. As an API consumer, I want to see when to create a new key and when to repeat the old one, so that I neither lose a movement nor record it twice.
34. As an API consumer, I want to see the difference between 201, 200 and 409 for a key, so that I can recognize a new movement, a repeat and a misused key.
35. As an employee, I want the key field in Swagger UI to start empty, so that I do not send an example key that somebody has already used.

### Requests from Swagger UI

36. As an employee, I want to send a protected request from Swagger UI with my current session, so that I can try the API without another tool.
37. As an employee, I want requests from Swagger UI to follow my role, so that the page gives me no additional permissions.
38. As a worker, I want to record a movement from Swagger UI with my own key, so that I can check how recording works.
39. As an employee whose session ended while the page was open, I want to sign in again with the sign-in operation on the page, so that I can continue.

### Maintenance

40. As a maintainer, I want a test to fail when an operation is added without a description, so that the document stays complete.
41. As a maintainer, I want a test to fail when the document describes an operation that does not exist, so that the document does not promise too much.
42. As a maintainer, I want a test to compare real responses with the described schemas, so that a changed response does not go unnoticed.
43. As a maintainer, I want one source for Swagger UI and `/openapi.json`, so that they cannot disagree.
44. As an administrator, I want Swagger UI to contact no external service, so that the address of the shop's API stays private.
45. As a maintainer, I want the server to refuse to start when the document is missing or is not valid YAML, so that the problem appears at deployment and not when somebody opens the page.
46. As a new developer, I want the README to explain how to start the server, sign in and open the documentation, so that I can use it at once.

## Implementation Decisions

### Document

- The document is written by hand in YAML at `docs/openapi.yaml`, in English, and uses OpenAPI 3.1. Version 3.1 was chosen because its schemas are ordinary JSON Schema, which the tests can use directly.
- It describes exactly the 24 existing operations. The documentation addresses are not described in it.
- The names of concepts follow the glossary: employee, session, password reset, reset code, movement, receipt, issue, stock level. A reset code is never called a token, a link or a confirmation code.
- Schemas and responses that repeat are defined once and referenced.
- Response schemas do not allow additional properties, so that the tests notice a field that is returned but not described. Request schemas do not forbid them, because the API ignores unknown fields.
- Input rules that a schema cannot express are explained in descriptions. Examples are trimming, the normalization of contacts and the number of decimal places that depends on the unit of measure.
- The server address in the document is relative, so requests go to the host that served the page.

### Operations and statuses

"Body" marks the operations that read a JSON body. They also have 413 and 415. Every operation except `GET /health` also has 500.

| Operation                              | Access                         | Body | Success  | Errors                       |
| -------------------------------------- | ------------------------------ | ---- | -------- | ---------------------------- |
| `GET /health`                          | public                         |      | 200      | 503                          |
| `POST /auth/login`                     | public                         | yes  | 200      | 400, 401, 429                |
| `POST /auth/password-reset/confirm`    | reset code                     | yes  | 204      | 400, 401, 429                |
| `GET /auth/me`                         | signed in                      |      | 200      | 401                          |
| `POST /auth/logout`                    | signed in                      |      | 204      | 401                          |
| `POST /auth/password`                  | signed in                      | yes  | 204      | 400, 401, 429                |
| `POST /auth/contacts/:contact/code`    | signed in                      |      | 202      | 401, 404, 409, 429, 502, 503 |
| `POST /auth/contacts/:contact/confirm` | signed in                      | yes  | 200      | 400, 401, 404                |
| `POST /employees`                      | administrator                  | yes  | 201      | 400, 401, 403, 409           |
| `GET /employees`                       | administrator, manager         |      | 200      | 400, 401, 403                |
| `PATCH /employees/:id`                 | administrator                  | yes  | 200      | 400, 401, 403, 404, 409      |
| `PATCH /employees/:id/contacts`        | administrator                  | yes  | 200      | 400, 401, 403, 404, 409      |
| `POST /employees/:id/deactivate`       | administrator                  |      | 200      | 401, 403, 404, 409           |
| `POST /employees/:id/activate`         | administrator                  |      | 200      | 401, 403, 404                |
| `POST /employees/:id/password-reset`   | administrator                  |      | 201      | 401, 403, 404, 409           |
| `POST /products`                       | administrator, manager         | yes  | 201      | 400, 401, 403, 409           |
| `GET /products`                        | all roles                      |      | 200      | 400, 401                     |
| `GET /products/:id`                    | all roles                      |      | 200      | 401, 404                     |
| `PATCH /products/:id`                  | administrator, manager         | yes  | 200      | 400, 401, 403, 404, 409      |
| `POST /products/:id/archive`           | administrator, manager         |      | 200      | 401, 403, 404, 409           |
| `POST /products/:id/restore`           | administrator, manager         |      | 200      | 401, 403, 404                |
| `POST /products/:id/receipts`          | administrator, manager, worker | yes  | 201, 200 | 400, 401, 403, 404, 409      |
| `POST /products/:id/issues`            | administrator, manager, worker | yes  | 201, 200 | 400, 401, 403, 404, 409      |
| `GET /products/:id/movements`          | all roles                      |      | 200      | 400, 401, 404                |

- All errors use the common format, an `error` object with `message` and optional `fields`. The only exception is 503 of `GET /health`, which returns `{"status":"error"}`.
- Response headers that a client needs are described: `Set-Cookie` of sign-in, `Retry-After`, `RateLimit` and `RateLimit-Policy` of 429, `WWW-Authenticate: Bearer` of the 401 that refuses a reset code, and `Cache-Control: no-store` of an issued reset code.
- 413, 415 and 500 are shared responses. The API returns 415 for an unsupported charset or content encoding. A body with another content type is not parsed, so it leads to 400 for missing fields.

### Access

- The session is described as an API key in the `session` cookie and applies to all operations by default. `GET /health` and `POST /auth/login` state explicitly that they need no authentication. `POST /auth/password-reset/confirm` replaces the session with the reset code scheme.
- OpenAPI 3.1 allows role names in the security requirement of an operation, also for a cookie. Each operation that is limited to some roles lists them there. The description repeats them in words, because it was not checked that Swagger UI shows the list. An operation open to every role has an empty list.
- The reset code is the separate permission for a password reset. It is described as a second security scheme, HTTP with the scheme `bearer`, and only `POST /auth/password-reset/confirm` uses it. The body of this operation has only `newPassword`. The API does not change.
- The description of the reset code says that it works once and for 15 minutes, ignores letter case and hyphens, starts no session and opens no other operation. It names the three ways to get a code: from an administrator, with an email to the service mailbox, and from the Telegram bot. Only the first one is an operation of this API.
- For `POST /auth/password-reset/confirm` the order of refusals is described: 429, then 401 for an unusable code whatever the body is, then the errors of the body.
- `POST /employees/:id/password-reset` returns `code` and `expiresAt`. Its description says that the code is shown only once and that the administrator must first check who is asking.
- The Authorize button of Swagger UI stays, because the reset code is entered there. For the session it has no effect: a browser does not let a script set the `Cookie` header, but it sends the cookie from sign-in by itself to the same address. The description of the session scheme says this and points to the sign-in operation.

### Idempotency key

- `Idempotency-Key` is a required header parameter in UUID format for receipts and issues, with no example or default value, so that Swagger UI leaves the field empty.
- Its description explains how to create a key, that each movement needs a new one, and that the same key is sent again only when the response was lost.

### Serving

- `/docs` serves Swagger UI and `/openapi.json` serves the document. Both are connected below the session check and are available to every role, in every environment. There is no new environment variable.
- The YAML file is read and parsed once, when the application is built. A missing or unparsable file stops the startup.
- `/docs` redirects to `/docs/`, which is the behavior of the chosen package.
- Swagger UI loads its description from `/openapi.json` and does not get a separate copy.
- The external validator of Swagger UI is turned off. By default the page can send the address of the description to `validator.swagger.io`.
- The compiled server reads the same file, so the `docs` folder must be present next to the compiled build.
- New dependencies: `swagger-ui-express` to serve the page and `yaml` to parse the document. New development dependency: `@types/swagger-ui-express`.

### README

- A new section explains how to start the server, sign in and open `/docs`.
- The API has no sign-in page, so the first sign-in uses the browser console: open `/health` on the same host, call `POST /auth/login` with `fetch`, then open `/docs`. The README gives the command with placeholders instead of real credentials.
- The section refers to the existing explanation of `COOKIE_SECURE=false` for local development over HTTP.
- The section says that requests from Swagger UI are real and change real data.
- The description of the project structure mentions the document and says that a new operation must be added to it.

## Testing Decisions

- A good test checks what a client can observe: statuses, headers and bodies. It does not check how the document is loaded or how Swagger UI is connected.
- There is one seam, which already exists: the application built by `createApp`, called over HTTP with `supertest`. The existing tests of authentication, employees and stock use it in the same way, and the shared test helpers already provide a database, sign-in and employees of each role, reset codes, and replacements for the email and Telegram services.
- One exception is deliberate. The list of real operations is read from the router inside Express, because an undescribed operation cannot be found over HTTP. A probe on Express 5.3 returned all 24 operations in this way. A major update of Express may require a change of this test.

The tests cover:

1. **Access.** `/docs`, an asset of Swagger UI and `/openapi.json` respond 401 in the common error format without a session. With a session of each role, the page (after its redirect) and the JSON respond 200. A reset code without a session does not open them.
2. **Operations.** The operations in the document and in the application are the same in both directions. The documentation addresses are the only explicit exception.
3. **Responses.** Every success status of all 24 operations matches the document, including both 201 and 200 for movements and the issue and use of a reset code. A response without a described body has no body.
4. **Errors.** One real example of each of 400, 401, 403, 404, 409, 429, 502 and 503 matches the document. For 401 there are two examples: a missing session and an unusable reset code.

- Responses are checked with `z.fromJSONSchema` from the installed `zod`, so there is no new package. Version 4.6.7 marks this function as semi-experimental, so an update of `zod` may break the test. A probe confirmed that it handles references to `$defs`, `null`, `date-time` and forbidden additional properties. It does not accept references to OpenAPI components (`Reference not found`), so the test must move the shared schemas to `$defs` and rewrite the references.

Checks during implementation that are not part of the test suite:

- Run the Redocly linter on the document once, from a temporary folder, without adding it to the project.
- In Chrome, with a temporary database outside the project and a test administrator:
  1. `/docs` and `/openapi.json` respond 401 before sign-in.
  2. The sign-in instruction from the README works, and `/docs` opens without console errors.
  3. `GET /auth/me` sent from Swagger UI responds 200.
  4. A receipt sent from Swagger UI with a new `Idempotency-Key` responds 201, and the same request again responds 200.
  5. A reset code issued from Swagger UI to a second test employee and entered in the Authorize dialog resets their password: 204, and 401 for a repeat.
- This check must not load the developer's `.env` file, because it could connect to the real email service, service mailbox or Telegram bot.

The feature is done when all these checks pass together with `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`, and the README contains the instructions.

## Out of Scope

- A separate client application, including a sign-in page.
- Deployment.
- Any change in the behavior of the 24 existing operations, their roles or the database.
- A new role, or any new way to get a reset code.
- Generation of the document from code, or of clients from the document.
- Automatic creation of `Idempotency-Key` values in Swagger UI.
- An environment variable that turns the documentation off.
- A permanent OpenAPI linter in the project or in CI.
- Tests for every combination of operation and error status.

## Further Notes

- The feature agrees with ADR 0001: the session remains a database session in a cookie.
- It also agrees with ADR 0003: no operation without a session starts a password reset, and the document must not suggest one.
- This spec describes the API after the `protected-password-recovery` feature. If the API changes before implementation, compare the table of operations with the code first.
- `swagger-ui-express` depends on `swagger-ui-dist`, which depends on `@scarf/scarf`, a package that collects installation statistics.
- No glossary term changes, because the feature adds no domain concept. No ADR is needed, because these decisions are easy to reverse.
