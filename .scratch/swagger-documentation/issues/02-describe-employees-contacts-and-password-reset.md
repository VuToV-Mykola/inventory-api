# 02: Describe employees, contacts and password reset

**What to build:** An employee reads in Swagger UI how to work with employees, confirm contacts and reset a password, and can go through a password reset on the page: an administrator issues a reset code, and the code entered in Authorize sets a new password. This covers ten operations: the seven under `/employees`, the two that send and confirm a contact code, and `POST /auth/password-reset/confirm`.

See `spec.md` in the feature folder for the statuses and roles of each operation and the decisions about the reset code.

**Blocked by:** 01 (Open the documentation after sign-in).

**Status:** ready-for-agent

- [ ] The ten operations are described with parameters, limits and defaults, bodies, success responses, errors and response headers.
- [ ] Every operation that is limited to some roles lists them in its security requirement and names them in its description.
- [ ] The descriptions explain that a role change or an ended session can refuse a write already in progress with 403 or 401.
- [ ] The reset code is a separate `bearer` security scheme, used only by `POST /auth/password-reset/confirm`. It is described as valid once and for 15 minutes, without regard to letter case and hyphens. It starts no session and opens no other operation.
- [ ] The description names the three ways to get a reset code and does not suggest that an operation without a session starts a reset. The words token, link and confirmation code are not used for it.
- [ ] The order of refusals of `POST /auth/password-reset/confirm` is described, and its 401 has the `WWW-Authenticate` header.
- [ ] The operation that issues a reset code says that the code is shown only once and that the administrator must first check who is asking. Its `Cache-Control: no-store` header is described.
- [ ] The response test covers every success status of the ten operations, and examples of 401 for an unusable reset code, 403, 404, 409, 502, and 503 for a contact that cannot be confirmed because its service is not configured.
- [ ] A test shows that a reset code without a session opens neither `/docs` nor `/openapi.json`.
- [ ] In Chrome, with a temporary database: a reset code issued from Swagger UI to a second test employee and entered in Authorize resets their password with 204, and a repeat responds 401.
