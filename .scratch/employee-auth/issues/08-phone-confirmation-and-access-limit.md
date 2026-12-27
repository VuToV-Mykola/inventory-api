# 08: Phone confirmation and access limit

**What to build:** A signed-in employee confirms their phone number with a code from a Telegram bot. From now on, an employee registered by an administrator has access to the rest of the API only after confirming both contacts.

**Blocked by:** 07 (Contact correction)

**Status:** ready-for-agent

**Spec:** `.scratch/employee-auth/spec.md`

## Acceptance criteria

- [x] The phone code follows the same rules, limits and responses as the email code, and is sent through the Telegram Bot API without an SDK.
- [x] The bot links a phone number to a chat only when a person shares their own contact in a private chat. Until then a request for a phone code responds 409 with the address of the bot and does not count towards the limits.
- [x] Changing a phone number deletes the code sent to the old number.
- [x] An employee with an unconfirmed contact can use only contact confirmation, the current employee and sign-out. Every other non-public address responds 403 with a message about unconfirmed contacts, which differs from the message about a missing role.
- [x] Access opens only after both contacts are confirmed, without a new sign-in. It is limited again when an administrator changes a contact.
- [x] The administrator created with the command is not limited and can confirm both contacts. An administrator registered over the API is limited like everyone else.
- [x] Without Telegram configuration the server starts with a warning and the request responds 503. Partial configuration stops the startup and names the variable.
- [x] When Telegram refuses the message or is unreachable, the response is 502 and the cause is logged without the code or the bot token.
- [x] Tests use a local HTTP server instead of Telegram and never contact it. Existing tests that use registered employees confirm their contacts first; their checks stay the same.
- [x] The service setup guide has its Telegram part, checked against the current Telegram documentation, and ends with the live check.
- [x] A person has completed live check 1 from the spec with real email and Telegram messages. Check 2 was skipped by the decision of the project owner. The result is recorded in this ticket.
- [x] Lint, type check, tests and build pass.

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`.

1. Without Telegram configuration, request a phone code: 503.
2. Sign in as a newly registered manager and request the employee list: 403 about unconfirmed contacts.
3. Confirm the email and request the list: still 403. Confirm the phone number and request the list: 200.
4. As the first administrator with unconfirmed contacts, request the list: 200.

## Comments

### Change of the delivery service, 2026-12-27

The ticket originally required SMS through Twilio. The project owner decided that delivery must be completely free. The Twilio documentation says that trial accounts do not support custom message bodies, so a free account cannot send our code. A Telegram bot replaced it, see the Telegram section of the spec.

### Live check, 2026-12-27

Environment: local development server on macOS, a real Telegram bot, Gmail over SMTP.

- Check 1 passed. The first administrator's phone number was corrected over the API: 200. The administrator requested a phone code: 202, and a real Telegram message arrived. They confirmed the phone number with the code from it: 200. The email had been confirmed with a real email in ticket 06, so both contacts are confirmed.
- Check 2 was not done. The project owner decided to skip it. The access limit of a registered employee is covered only by automated tests, with local servers instead of the real services.
