# 10: Registration by a deactivated administrator

**What to build:** An administrator who is deactivated while their registration request is in progress does not add a new employee. Today the request still succeeds, so a deactivated administrator can register another administrator, sign in as them and regain access.

**Blocked by:** 04 (Deactivation and activation)

**Status:** ready-for-agent

**Spec:** `.scratch/employee-auth/spec.md`

## Cause

`requireSession` checks the administrator at the start of the request. `registerEmployee` then waits for the password hash and inserts the employee without a second check. A deactivation that arrives during the hashing is not noticed.

Measured on the code of ticket 04 with one server process: in 50 of 50 attempts, a deactivation sent 5 ms after the registration completed first, and the registration of a new administrator still responded 201.

## Acceptance criteria

- [x] The new employee is inserted in a transaction that first checks that the acting administrator is still active. The password is hashed before the transaction.
- [x] When the administrator is no longer active, the response is the same 401 as without a session, and no employee is added.
- [x] That 401 comes before the check of taken fields, so the response does not reveal which contacts or usernames exist.
- [x] A test deactivates the administrator during the hashing and fails without the fix.
- [x] An active administrator still receives 201, and 409 for taken fields, including when two registrations arrive at the same time.
- [x] The first administrator command still works, because it has no acting administrator.
- [x] Lint, type check, tests and build pass.

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`. The moment during the hashing is too short to reach by hand, so the automated test covers it.

1. As the first administrator, register a second administrator: 201. Sign in as them.
2. As the first administrator, deactivate the second one: 200.
3. Register an employee with the second administrator's cookie: 401. Request the list as the first administrator: the employee is not in it.
4. Register the same employee as the first administrator: 201. Repeat: 409 with the field names.
