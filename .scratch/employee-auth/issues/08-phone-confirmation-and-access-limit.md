# 08: Phone confirmation and access limit

**What to build:** A signed-in employee confirms their phone number with a code from an SMS. From now on, an employee registered by an administrator has access to the rest of the API only after confirming both contacts.

**Blocked by:** 07 (Contact correction)

**Status:** ready-for-agent

**Spec:** `.scratch/employee-auth/spec.md`

## Acceptance criteria

- [ ] The phone code follows the same rules, limits and responses as the email code, and is sent through the Twilio Messages API without the SDK.
- [ ] Changing a phone number deletes the code sent to the old number.
- [ ] An employee with an unconfirmed contact can use only contact confirmation, the current employee and sign-out. Every other non-public address responds 403 with a message about unconfirmed contacts, which differs from the message about a missing role.
- [ ] Access opens only after both contacts are confirmed, without a new sign-in. It is limited again when an administrator changes a contact.
- [ ] The administrator created with the command is not limited and can confirm both contacts. An administrator registered over the API is limited like everyone else.
- [ ] Without Twilio configuration the server starts with a warning and the request responds 503. Partial configuration stops the startup and names the variable.
- [ ] When Twilio refuses the message or is unreachable, the response is 502 and the cause is logged without the code or the credentials.
- [ ] Tests use a local HTTP server instead of Twilio and never contact it. Existing tests that use registered employees confirm their contacts first; their checks stay the same.
- [ ] The service setup guide has its Twilio part, checked against the current Twilio documentation, and ends with the live check.
- [ ] A person has completed live checks 1 and 2 from the spec with real email and SMS. The result is recorded in this ticket.
- [ ] Lint, type check, tests and build pass.

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`.

1. Without Twilio configuration, request a phone code: 503.
2. Sign in as a newly registered manager and request the employee list: 403 about unconfirmed contacts.
3. Confirm the email and request the list: still 403. Confirm the phone number and request the list: 200.
4. As the first administrator with unconfirmed contacts, request the list: 200.
