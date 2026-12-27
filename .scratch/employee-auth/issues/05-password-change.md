# 05: Password change

**What to build:** A signed-in employee replaces their password by giving the current one. Everyone else who used the old password loses access.

**Blocked by:** 01 (Sign-in and protection by default)

**Status:** ready-for-agent

**Spec:** `.scratch/employee-auth/spec.md`

## Acceptance criteria

- [ ] The current password is required. A wrong one responds 400 with a message for that field, not 401.
- [ ] The new password follows the same rules as at registration.
- [ ] The session used for the change keeps working. All other sessions of the employee end.
- [ ] The old password no longer works, and the new one does.
- [ ] A sign-in with the old password that is in progress during the change does not create a session.
- [ ] Lint, type check, tests and build pass.

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`.

1. Sign in twice to get two cookies. Change the password with the first: 204.
2. Request the current employee with the first cookie: 200. With the second: 401.
3. Sign in with the old password: 401. With the new one: 200.
4. Change the password with a wrong current password: 400.
