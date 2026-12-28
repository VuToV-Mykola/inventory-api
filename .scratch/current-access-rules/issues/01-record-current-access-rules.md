# 01: Record the current access rules

**What to build:** A reader of the `employee-auth` spec learns which endpoints work without a session now, why a password reset needs a reset code, and which later specs replaced the outdated sections. The API does not change. See the [spec](../spec.md).

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

Access by default:

- [ ] The section says that without a session only `GET /health` and `POST /auth/login` are available, and that there is no self-registration.
- [ ] A separate item says that `POST /auth/password-reset/confirm` requires a single-use reset code and that `POST /auth/password-reset/request` was removed.
- [ ] The section says that access does not depend on contact confirmation.

API contract:

- [ ] The table has no row for `POST /auth/password-reset/request`.
- [ ] The access of `POST /auth/password-reset/confirm` is `reset code`, and the access of `POST /auth/password` is `any employee`.
- [ ] The response to an unusable reset code is 401.

Outdated sections:

- [ ] Each section that describes the reset by a link or the limit for unconfirmed contacts has a short note that names the replacing spec. Its original text has not changed.

Checks:

- [ ] Every changed statement agrees with the code and the README.
- [ ] The `Status` of the `employee-auth` spec is still `done`, and its tickets have not changed.
- [ ] Lint, type check, tests and build pass.
