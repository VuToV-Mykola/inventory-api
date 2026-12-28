# Protected password recovery

Status: ready-for-agent

## Problem Statement

An employee who forgot their password can reset it only through a link sent to a confirmed email address. An employee who confirmed only their phone number, or no contact at all, cannot get their access back, and an administrator has no way to help them. When the only administrator forgets the password, the shop has to create another administrator.

The reset also starts at a public endpoint that anyone can call, and the link needs a page of a frontend that the project does not have.

## Solution

An employee asks for a reset code in one of three ways: an email with the subject `RESET` to the service mailbox, `/reset` in a private chat with the Telegram bot, or an administrator who has checked who they are. One confirmed contact, the email address or the phone number, is enough to do it alone. An administrator can also reset their own forgotten password with a command on the server.

The employee sends the code and a new password to the API and signs in again. The code works once, for 15 minutes, and gives no other access. Nobody except the employee knows the new password. Without a session or a code, only the health check and sign-in are available.

## User Stories

### Access rules

1. As an employee without confirmed contacts, I want to sign in and use everything that my role allows, so that confirmation does not stop my work.
2. As an employee without confirmed contacts, I want to change my password with my current password, so that I can protect my access.
3. As an employee with only a confirmed email address, I want to reset a forgotten password on my own, so that I do not need a confirmed phone number as well.
4. As an employee with only a confirmed phone number, I want to reset a forgotten password on my own, so that I do not need a confirmed email address as well.
5. As an administrator with a confirmed contact, I want to use the same ways as other employees, so that I do not need another administrator.
6. As a shop owner, I want no public endpoint that starts a password reset, so that outsiders cannot send messages to employees through the API.
7. As a shop owner, I want an employee without confirmed contacts to be unable to reset a password alone, so that a misspelled contact does not give a stranger their access.

### Setting a new password

8. As an employee with a reset code, I want to set a new password with one request, so that I can sign in again.
9. As an employee, I want to type the code in upper or lower case, with or without hyphens, so that a code told in person is easy to enter.
10. As an employee, I want an invalid new password to keep my code, so that I can correct the password and try again.
11. As an employee, I want a clear 401 response for an expired, used, withdrawn or wrong code, so that I know that I need a new one.
12. As an employee, I want all my old sessions to end after the reset, so that a person who knew the old password loses access.
13. As an employee, I want the reset not to sign me in, so that the code cannot be used as a session.
14. As an employee, I want a code to stop working after a password change, a reset or my deactivation, so that an old message cannot be used later.
15. As an employee, I want the code sent to a contact to stop working when that contact changes, so that the previous address or number gives no access.
16. As a shop owner, I want only one of two simultaneous requests with the same code to succeed, so that nobody replaces the password that was just set.
17. As a shop owner, I want failed attempts to be limited by IP address, so that nobody can overload the endpoint.

### Help from an administrator

18. As an administrator, I want to issue a reset code to an employee whose identity I have checked, so that they can work again without any confirmed contact.
19. As an administrator, I want to issue a code to another administrator, so that they do not need access to the server.
20. As an administrator, I want to see when the code expires, so that I can tell the employee.
21. As an administrator, I want a new code to replace the one that I issued before, so that a lost code is of no use.
22. As an administrator, I want a 409 response for my own record, so that a person at my open session cannot replace my password.
23. As an administrator, I want a 409 response for a deactivated employee and a 404 response for an unknown one, so that I know why there is no code.
24. As an employee, I want to set the new password myself, so that the administrator does not know it.
25. As a manager or a worker, I want a 403 response when I try to issue a code, so that the limit of my role is clear.
26. As a shop owner, I want the codes issued by an administrator to stop working when that administrator is deactivated or loses the role, so that they cannot return through another employee's record.

### The only administrator

27. As the only administrator without confirmed contacts, I want to reset my password with a command on the server, so that I keep my record and do not create another administrator.
28. As an administrator, I want the command to show whose password it will change and ask me to confirm, so that I do not change the wrong record.
29. As an administrator, I want to type the password twice without seeing it, so that it does not stay on the screen or in the command history.
30. As a shop owner, I want the command to refuse managers, workers and deactivated administrators, so that it does not go around the other rules.

### Email

31. As an employee, I want to ask for a code with an email whose subject is `RESET`, so that I do not need a session or a page.
32. As an employee, I want the code to go only to my confirmed address on record, so that a forged sender receives nothing.
33. As an employee, I want forged requests not to replace the code that I already received, so that nobody can stop my reset.
34. As an employee, I want to ask again after the email server refused the message, so that a temporary failure does not make me wait.
35. As an owner of the mailbox, I want the API to leave my emails unread and in place, so that I can use the same mailbox for other work.
36. As an owner of the mailbox, I want automatic replies, mailing lists and delivery failures to be ignored, so that two systems do not write to each other without end.
37. As a person who runs the server, I want old emails to be ignored at the first start and after a long stop, so that employees do not receive codes that nobody expects.

### Telegram

38. As an employee, I want to send `/reset` to the bot and share my own number to receive a code, so that I can reset my password from my phone.
39. As an employee, I want only the Telegram account with which I confirmed my number to receive the code, so that the next owner of the number cannot reset my password.
40. As an employee with a new Telegram account on the same number, I want to confirm the number again after I sign in, so that I can use Telegram for a reset later.
41. As an employee who confirmed the number before this feature, I want to confirm it again, so that the API learns my Telegram account.
42. As a person who is not an employee, I want to receive the same answer as an employee who cannot get a code, so that the bot does not show who works in the shop.
43. As an employee, I want sharing my number without `/reset` to work as before, so that I can still receive confirmation codes.

### Running the server

44. As a person who runs the server, I want contact confirmation by email to work without IMAP, so that the mailbox is optional.
45. As a person who runs the server, I want the server not to start with incomplete IMAP settings, so that I notice the mistake at once.
46. As a person who runs the server, I want the API to keep working when the mailbox or Telegram is not available, so that a failure there does not stop the shop.
47. As a person who runs the server, I want an email or a Telegram message that arrives twice to create one code, so that a restart causes no duplicates.
48. As a person who runs the server, I want old reset links to stop working after the update while passwords stay the same, so that the change is safe.
49. As a person who runs the server, I want the log to show who issued a code and when a password was reset, without codes, passwords or contacts, so that I can investigate a problem safely.

## Implementation Decisions

### Reset codes

- A code has 16 random characters of Crockford Base32 in four groups with hyphens, for example `7K3M-Q9XR-2FHT-W8PD`. It comes from a cryptographically secure generator. Letter case and hyphens do not matter when it is used. All ways use this format.
- The database keeps only the SHA-256 hash of the normalized code, with the employee, the way it was issued, the expiry time and, for a code from an administrator, the id of that administrator.
- A code works once and for 15 minutes from the moment it was issued. Handling the same request again does not extend it.
- An employee has at most one code for each way: email, phone and administrator. A new request in Telegram or by an administrator replaces the code of the same way. An email does not replace an email code that is still valid.
- Codes are withdrawn as follows. The withdrawal and its cause are in one transaction.

| Cause                                                       | Codes that stop working                                 |
| ----------------------------------------------------------- | ------------------------------------------------------- |
| Successful reset, password change or deactivation           | all codes of the employee                               |
| Changed email address or phone number                       | the code of that contact                                |
| The phone number is confirmed with another Telegram account | the phone code                                          |
| An administrator is deactivated or loses the role           | all codes that they issued, also after the role returns |

- A change of the role of the employee who has the code does not withdraw it.

### `POST /auth/password-reset/confirm`

- The code is accepted only in the header `Authorization: Bearer <code>`. The former `token` field, URL parameters and the session cookie give no access. The code gives no access to any other endpoint.
- The body is JSON with `newPassword`, under the rules of registration.
- The checks have this order: the limit (429), the code (401), the body (400). A missing or unusable code responds 401 with `Invalid or expired code` and the header `WWW-Authenticate: Bearer`, also when the JSON is malformed.
- An invalid new password responds 400, names the field in `error.fields` and does not use up the code.
- Success responds 204. The new password, the withdrawal of all codes and the end of all sessions are one transaction. No session starts, and the sign-in limits are not cleared.
- Password hashing is asynchronous, so the transaction checks again that the code is valid and the employee is active. For an email or phone code it also checks that the contact is still the confirmed one, and for a code from an administrator that its issuer is still an active administrator.
- After 100 responses with 401 to one IP address in 15 minutes, the endpoint responds 429 with the same headers as sign-in. The trust in proxies and the grouping of IPv6 addresses are those of sign-in. Responses with 204 and 400 do not count.
- `POST /auth/password-reset/request` is removed. Like every unknown address, it responds 401 without a session and 404 with one.

### `POST /employees/:id/password-reset`

- Only an administrator may use it. A manager or a worker receives 403 with the existing role message. It takes no body.
- It responds 201 with `code` and `expiresAt`, and the header `Cache-Control: no-store`. The code is shown only once.
- An unknown or malformed id responds 404 with `Employee not found`. The administrator's own record and a deactivated employee respond 409.
- The employee may have any role and needs no confirmed contact.
- The write uses the shared check of the session and the role from the present employee endpoints.
- There is no limit on the number of codes. The API cannot prove that the administrator checked the employee's identity, so the README describes this duty.

### Command on the server

- `npm run password:reset` and, for the compiled build, `npm run password:reset:prod`.
- The command is interactive. It asks for a login, shows the record that it found, asks for confirmation, and asks twice for the new password without displaying it. The password cannot be passed as an argument.
- It accepts only an active administrator, and checks the role and the activity again in the transaction of the write. Otherwise it changes nothing.
- The new password, the end of all sessions and the withdrawal of all codes of this administrator are one transaction. It does not create a record and does not change the role or the status.
- It replaces the advice in the README to create another administrator when nobody can sign in.

### Requests by email

- The API checks `INBOX` every 30 seconds, one check at a time. After an error the pause grows up to 60 seconds, and the rest of the API keeps working.
- The connection uses TLS from the first byte and always checks the certificate. STARTTLS is not supported.
- `IMAP_HOST`, `IMAP_PORT`, `IMAP_USER` and `IMAP_PASSWORD` are required together, and they need the SMTP group. The server does not start with incomplete settings. SMTP without IMAP keeps sending confirmation codes. The mailbox may be the one of SMTP or another one.
- `PASSWORD_RESET_URL` is removed from the configuration, the example and the documents. A value that is still set is ignored.
- The mailbox is opened read-only, and only the necessary headers are read, not the text of the emails.
- A request is an email with the subject `RESET`, without regard to letter case and spaces around it. Automatic emails, mailing lists, delivery failures and emails from the shop's own addresses are ignored.
- The sender address only helps to find the employee. The code goes to the confirmed address on record of an active employee, never to `Reply-To`. No other sender receives an answer.
- For each mailbox the database keeps `UIDVALIDITY` and the last handled UID. Emails are handled in the order of UIDs. The position moves in the same transaction that creates the code, before the message is sent. An ignored email also moves it, and a failure before the commit does not.
- The first start and a new `UIDVALIDITY` begin at the end of the mailbox. An email is handled only if it arrived at most 15 minutes ago by the `INTERNALDATE` of the server, not by its `Date` header.
- If the email server certainly did not accept the message, only the code of this attempt is withdrawn, and the next email can create a new one. If the result is unknown, the code stays valid. The API never sends again by itself.
- If the server stops between the commit and the sending, the employee waits until the code expires and asks again. This is accepted.
- Reading IMAP needs a new dependency, `imapflow` 2.15.2. No parser of emails is needed.

### Requests in Telegram

- `/reset` in a private chat opens a window of 10 minutes, kept in memory. The first own contact card shared in the window is the request and closes it. After a restart the employee sends `/reset` again.
- The card must not be forwarded, and its `user_id` must be the sender. Messages older than 15 minutes by their `date` are ignored.
- Confirmation of a phone number records the Telegram account to which the confirmation code was really sent. A reset code goes only to an active employee with this confirmed number and the same account.
- Sharing a number still links the chat for confirmation codes, with and without `/reset`. It does not change the recorded account.
- A request for a confirmation code for a confirmed phone number responds 409 only when the linked Telegram account is the recorded one. When it differs or none is recorded, the employee can confirm the number again. `phoneConfirmed` stays `true` meanwhile, and the new confirmation records the new account.
- An unknown number, an unconfirmed one, a deactivated employee and another Telegram account receive the same neutral answer with the advice to ask an administrator.
- The exact `update_id` of a handled message is kept for 48 hours for each bot. This record and the code are one transaction. An update with a recorded id is not handled again. Ids are not compared by size, because after a week without updates Telegram continues from a random number.
- Polling begins without an offset at the start and after 24 hours without updates. Otherwise the offset moves after each handled update, also when the handling failed.
- There is still no webhook, SMS or public endpoint.

### Limits on sending

- For email and for Telegram, separately: 1 attempt per minute and 5 per hour for each employee. An attempt that failed counts. An email that is ignored because of a valid code does not.
- Above the limit an email is ignored, and the bot asks the employee to try again later. The counters are in memory, as the present ones are.

### Log

- The log records an issued code and a successful reset, with the id of the employee and the way, and for a code from an administrator the id of that administrator.
- A refusal or a failure is recorded only as a category, with the id of the employee when it is known.
- Codes, passwords, contacts, mailbox credentials and raw errors of the email and Telegram services are never recorded for a password reset.

### Migration

- The present reset links are deleted, so they stop working. Employees, passwords, sessions and all other data stay.
- An employee who confirmed a phone number before has no recorded Telegram account until they confirm it again.

### Order of work

- Ticket 01: the confirmation endpoint, the migration, and codes from an administrator. It removes the public request and the links.
- Ticket 02: the command on the server. Ticket 03: requests by email. Ticket 04: requests in Telegram. Each of them is blocked only by ticket 01.
- Each ticket updates the README, the service setup guide and the example configuration where it changes them, and ends with a check by requests to the API.

## Testing Decisions

- A good test shows behaviour through HTTP requests: the status, the body, and what a later request can or cannot do. It does not check internal functions.
- The main seam already exists: the HTTP API of the application, called with Supertest, with a real SQLite database. A code reaches the test in the way that an employee receives it: in a response, an email or a Telegram message.
- Time is controlled in the tests of expiry, limits, windows and pauses. No test waits in real time.
- The local SMTP server and the local server in place of Telegram stay as they are. The mailbox is a new boundary: the reader of emails uses a small interface, and the tests give it a fake mailbox.
- A separate test checks that the real mailbox adapter asks `imapflow` for the right things: read-only access, UIDs, `INTERNALDATE`, only the chosen headers, and TLS with a checked certificate. The project does not get its own IMAP server. A person checks a real connection once after the setup.
- The tests of the confirmation cover:
  - a missing, malformed, expired, used and withdrawn code, each cause of withdrawal, and a code in the URL, the body or the cookie;
  - malformed JSON and an invalid password with a bad code (401) and with a good one (400), and the same code used successfully afterwards;
  - two simultaneous requests with one code: one 204 and one 401;
  - a code, a contact, the employee or the issuer that changes while the password is being hashed;
  - after success: the old session gets 401, the old password 401 and the new password 200.
- The tests of codes from an administrator cover every role, the own record, a deactivated and an unknown employee, a session or role that changes during the request, and an issuer who loses the role and gets it back.
- The tests of email cover an employee with only a confirmed email address up to 204, a forged sender, a different `Reply-To`, each kind of ignored email, a repeated email, a restart before and after the commit, a new `UIDVALIDITY`, old emails, the limits, and a certain and an unknown failure of SMTP.
- The tests of Telegram cover an employee with only a confirmed phone number up to 204, a group chat, a forwarded or someone else's card, a closed window, another Telegram account, a repeated confirmation of the number, the same update twice, a new update with a smaller id after a long pause, and the limits.
- The tests of the command prove its effect over the API: the old password and the old session get 401, and the new password gets 200.
- The migration is tested on a database with data from the previous version: an old link gives no access, and the password and the session still work.
- One test shows that an employee without confirmed contacts signs in and uses the API within their role, and receives no code by email or in Telegram.
- Log output is checked for codes, passwords and contacts.
- Present tests that describe the public request and the links are replaced, because the requested behaviour changes. The tests of contact confirmation must pass, except for the new rule for a confirmed phone number.
- Prior art: the tests of password reset, contact and phone confirmation, access during a request, and separate server processes.

## Out of Scope

- A page or a frontend for the reset.
- SMS, a Telegram webhook, and any other public endpoint.
- Self-registration of employees.
- A new password set by an administrator for an employee.
- An audit table, and a message to the employee after a reset.
- Any use of the text of incoming emails, and changes in the mailbox.
- A limit on the codes that administrators issue.
- Swagger, which belongs to the separate feature `swagger-documentation`.

## Further Notes

- The branch is merged into `main` after all four tickets, because between tickets 01 and 03 nobody can reset a password alone.
- Tickets 02 to 04 can be done in parallel. Migrations made in parallel have the same number, so the later one is generated again after the earlier one is merged.
- Copy the database before the update, and run the usual migration command together with it.
- ADR 0003 records why a password reset starts outside HTTP. The glossary has the new meaning of Password reset and the new term Reset code.
- The name of the feature keeps the word "recovery", which the glossary avoids. The documents, the endpoints and the code say "password reset".
