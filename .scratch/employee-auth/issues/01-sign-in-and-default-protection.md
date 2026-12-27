# 01: Sign-in and protection by default

**What to build:** A person with access to the server creates the first administrator with a command. The administrator signs in with a username, email or phone number, sees who they are signed in as, and signs out. Every other address requires a session, so endpoints added later are protected without extra work.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Spec:** `.scratch/employee-auth/spec.md`

## Acceptance criteria

- [ ] The command asks for all employee fields, does not display the password, and does not accept it as an argument. It names a field that is invalid or already taken.
- [ ] The command works from the source and from the compiled build. The administrator it creates has unconfirmed contacts and is exempt from the contact confirmation limit.
- [ ] The employee and session tables match the data model in the spec, including the confirmation times, the exemption and the deactivation time, so later tickets do not have to fill in existing records. The migration is generated.
- [ ] Sign-in works with each of the three identifiers, in any letter case and with common phone formatting.
- [ ] An unknown login and a wrong password give the same 401, and a hash is verified in both cases.
- [ ] When a session is created, the same transaction checks that the employee is active and that the password hash has not changed since it was verified.
- [ ] The database holds only the hash of the session token. The cookie has the attributes from the spec, and `COOKIE_SECURE` controls `Secure`.
- [ ] A session stops working after sign-out and after seven days. Signing out does not affect other sessions. A sign-in deletes expired sessions.
- [ ] Without a session every address except health and sign-in responds 401, including unknown ones. With a session an unknown address responds 404. The existing unknown-route test is updated.
- [ ] The request log contains no session token and no password.
- [ ] The README and the example environment file describe the command, the migration step and the new variable.
- [ ] Lint, type check, tests and build pass.

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`.

1. Request the current employee without a cookie: 401. Request an unknown address: 401. Request health: 200.
2. Create an administrator with the command, sign in, and request the current employee with the cookie: 200.
3. Request an unknown address with the cookie: 404.
4. Sign out: 204. Request the current employee with the old cookie: 401.
