# 09: Password reset

**What to build:** An employee who forgot the password requests an email with a link, sets a new password, and signs in with it. Nobody can use the request to find out who works in the shop.

**Blocked by:** 02 (Sign-in limits), 05 (Password change), 07 (Contact correction)

**Status:** ready-for-agent

**Spec:** `.scratch/employee-auth/spec.md`

## Acceptance criteria

- [x] Both reset endpoints are public. They are the only public endpoints besides health and sign-in.
- [x] A request responds 202 for any well-formed email and does not wait for the message to be sent.
- [x] Only an active employee with a confirmed email receives a message. Unknown, unconfirmed and deactivated addresses do not.
- [x] The link opens the configured frontend page and carries the token. The database holds only the hash of the token.
- [x] The token works once, for one hour, and is replaced by a newer request. Any unusable token responds 400 with one common message.
- [x] A reset changes the password and ends all of the employee's sessions. It does not sign the employee in.
- [x] A password change, a changed email and deactivation each delete the employee's reset token.
- [x] Requests use the two limits from ticket 02, and every request counts.
- [x] Without SMTP every request responds 503. With SMTP, `PASSWORD_RESET_URL` is required at startup.
- [x] Tokens and passwords never appear in the log. Sending failures do.
- [x] The service setup guide describes the link address.
- [x] A person has completed live check 3 from the spec with a real email. The result is recorded in this ticket.
- [x] Lint, type check, tests and build pass.

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`.

1. Without SMTP configuration, request a reset: 503.
2. With SMTP configured, request a reset for a confirmed email and for an unknown one: 202 for both, with the same body.
3. Set a new password with the token from the email: 204. Repeat with the same token: 400.
4. Request the current employee with an old cookie: 401. Sign in with the new password: 200.

## Comments

### Live check, 2026-12-27

Check 3 passed, as reported by the project owner: a password was reset with the link from a real email.
