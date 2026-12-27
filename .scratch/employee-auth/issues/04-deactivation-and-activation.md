# 04: Deactivation and activation

**What to build:** When an employee leaves, an administrator deactivates them. They lose access immediately on every device and cannot sign in. The employee stays on record and can be activated again.

**Blocked by:** 03 (Registration and employee list)

**Status:** ready-for-agent

**Spec:** `.scratch/employee-auth/spec.md`

## Acceptance criteria

- [ ] Deactivation sets the deactivation time and deletes all of the employee's sessions in one transaction.
- [ ] A deactivated employee who enters the correct password receives the same 401 as for a wrong password. The reason is only in the log.
- [ ] Activation allows sign-in again. Old cookies stay invalid, and confirmed contacts stay confirmed.
- [ ] An administrator who deactivates themselves receives 409. An unknown employee responds 404.
- [ ] Repeating either action succeeds and changes nothing.
- [ ] When two administrators deactivate each other at the same time, one of them stays active.
- [ ] Managers and workers receive 403.
- [ ] Lint, type check, tests and build pass.

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`.

1. Sign in as a worker. As the administrator, deactivate the worker: 200.
2. Request the current employee with the worker's cookie: 401. Sign in as the worker: 401.
3. Activate the worker: 200. The old cookie: 401. A new sign-in: 200.
4. As the administrator, deactivate yourself: 409.
