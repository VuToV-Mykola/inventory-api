# 06: Email confirmation

**What to build:** A signed-in employee requests a code, receives it by email, and confirms that the address is theirs.

**Blocked by:** 04 (Deactivation and activation)

**Status:** ready-for-agent

**Spec:** `.scratch/employee-auth/spec.md`

## Acceptance criteria

- [ ] A code follows the rules in the spec: 6 digits, 10 minutes, single use, 5 failed attempts, replaced by a new request.
- [ ] Requests are limited to 1 per minute and 5 per hour, then respond 429.
- [ ] An invalid, used, expired or replaced code responds 400 with one common message. An already confirmed email responds 409.
- [ ] The current employee and the employee list show the email as confirmed afterwards.
- [ ] Without SMTP configuration the server starts with a warning and the request responds 503. Partial configuration stops the startup and names the variable.
- [ ] When the email server refuses the message or is unreachable, the response is 502 and the cause is logged.
- [ ] Deactivation also deletes the employee's codes.
- [ ] The code storage and rules work for any contact type, so that ticket 08 adds only the SMS delivery.
- [ ] Tests use a real SMTP server inside the test process. Codes never appear in the log.
- [ ] The service setup guide exists with its email part, checked against the provider's current documentation. The README links to it.
- [ ] A person has confirmed the first administrator's email with a code from a real email. The result is recorded in this ticket.
- [ ] Lint, type check, tests and build pass.

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`.

1. Without SMTP configuration, request an email code: 503.
2. With SMTP configured, request a code: 202. Request another at once: 429.
3. Confirm with a wrong code: 400. Confirm with the code from the email: 200.
4. Request the current employee: the email is confirmed.
