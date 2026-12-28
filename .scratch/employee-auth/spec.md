# Employee authentication

Status: done

Terms in this spec follow `GLOSSARY.md`. All project documentation for this feature is written in English.

## Problem Statement

Anyone who can reach the Inventory API can use it. The shop cannot tell which employee makes a request, cannot limit an action to certain roles, and cannot withdraw access when an employee leaves. Every endpoint added from now on would be open unless its author remembered to protect it.

## Solution

> **Changed later:** employees use the API without confirmed contacts, see the spec of `employee-administration`. A forgotten password is reset with a reset code, not a link, see the spec of `protected-password-recovery`.

Employees sign in with a username, email or phone number and a password. A successful sign-in starts a session that lasts seven days and is carried by a cookie. Every endpoint requires a session unless it is explicitly public.

An administrator registers employees, gives each one a role, and deactivates those who leave. Deactivation ends all of the employee's sessions at once and prevents new ones. The first administrator is created with a command on the server.

A registered employee signs in and confirms their email and phone number with codes sent to them. Until both are confirmed, they cannot use the rest of the API. An administrator created with the command also confirms their contacts with real codes, which proves that the email service and the Telegram bot work, but their access is not limited in the meantime.

Employees can change their own password. An employee who forgot it can reset it through email.

## User Stories

> **Changed later:** stories 31 and 35 describe a limit for unconfirmed contacts that the spec of `employee-administration` removed. Stories 40 and 41 describe a reset by a link that the spec of `protected-password-recovery` replaced with reset codes.

### First administrator

1. As the person who deploys the API, I want to create the first administrator with a command on the server, so that the system can be used without opening registration to the public.
2. As the person who deploys the API, I want to type the password without it being displayed or passed as a command argument, so that it does not stay on the screen or in the shell history.
3. As the person who deploys the API, I want to create another administrator with the same command, so that I can regain access if every administrator is locked out.
4. As the person who deploys the API, I want the command to explain which value is invalid or already taken, so that I can correct it.

### Sign-in, sign-out and the current employee

5. As an employee, I want to sign in with my username, email or phone number, so that I can use whichever I remember.
6. As an employee, I want letter case in my username and email to be ignored, so that a capital letter does not stop me from signing in.
7. As an employee, I want spaces, brackets and hyphens in my phone number to be ignored, so that I can type it the way I am used to.
8. As an employee, I want to stay signed in for seven days, so that I do not sign in on every visit.
9. As an employee, I want to be signed in on several devices at once, so that I can use both a computer and a phone.
10. As an employee, I want to sign out on one device without affecting the others, so that I can safely leave a shared computer.
11. As an employee, I want to see who I am signed in as, so that the client can show my name and the actions my role allows.
12. As an employee, I want a clear response when my session has ended, so that the client can send me to the sign-in page.
13. As an employee, I want a colleague's failed sign-ins not to lock me out, so that I can work even though we share the shop's IP address.

### Registration and employee list

14. As an administrator, I want to register an employee with a first name, last name, username, email, phone number, role and initial password, so that they can start work.
15. As an administrator, I want to register an employee with any role, including administrator, so that I am not the only person who controls access.
16. As an administrator, I want to know which field is invalid, so that I can correct it.
17. As an administrator, I want to know whether the username, email or phone number is already taken, so that I do not register the same person twice.
18. As an administrator, I want to list all employees, including deactivated ones, so that I can find a person and see whether they have access.
19. As a manager, I want to list all employees, so that I know who works in the shop.
20. As a manager or worker, I want to be refused when I try to control another employee's access, so that only administrators hold that responsibility.
21. As a worker, I want my contact details to be visible only to administrators and managers, so that they are not open to everyone.

### Deactivation and activation

22. As an administrator, I want to deactivate an employee who leaves, so that they lose access immediately on every device.
23. As an administrator, I want a deactivated employee to be unable to sign in with their old password, so that ending their sessions is not undone by a new sign-in.
24. As an administrator, I want a deactivated employee to stay on record, so that their past actions can still be attributed to them.
25. As an administrator, I want to activate an employee again, so that I can correct a mistake or bring back a returning employee.
26. As an administrator, I want to be prevented from deactivating myself, so that the shop always has an active administrator.

### Contact confirmation

27. As an employee, I want to receive a code by email and a code in Telegram, so that I can prove that both contacts are mine.
28. As an employee, I want to ask for the codes after I sign in, so that they do not expire before I first use the system.
29. As an employee, I want to request a new code when the previous one is lost or expired, so that I am not stuck.
30. As an employee, I want to see which of my contacts are still unconfirmed, so that I know what is left to do.
31. As an employee with unconfirmed contacts, I want a refusal that says so, so that I do not mistake it for a missing role.
32. As an administrator, I want to correct an employee's email or phone number, so that a typing mistake at registration does not lock them out.
33. As an administrator, I want a corrected contact to require confirmation again, so that a new mistake is noticed.
34. As an administrator, I want to see which employees have unconfirmed contacts, so that I can help them.
35. As the person who deploys the API, I want the administrator created with the command to have full access before confirming their contacts, so that the system can be managed even when email or Telegram does not work.
36. As the shop owner, I want codes to be limited in lifetime, attempts and number, so that they cannot be guessed and nobody is flooded with messages.

### Passwords

37. As an employee, I want to change my password by giving the current one, so that the administrator no longer knows it.
38. As an employee, I want a password change to end my other sessions, so that anyone else who used my password loses access.
39. As an employee, I want to remain signed in on the device where I changed the password, so that my work is not interrupted.
40. As an employee who forgot the password, I want to request a reset by email, so that I can regain access without an administrator.
41. As an employee, I want the reset link to work once and for one hour, so that an old email cannot be used against me.
42. As an employee, I want a password reset to end all my sessions, so that an intruder loses access.
43. As an employee, I want a long password without rules about digits or symbols, so that I can use a phrase I remember.

### Protection

44. As the shop owner, I want every endpoint to require a session by default, so that a forgotten check does not expose data.
45. As the shop owner, I want sign-in attempts to be limited, so that passwords cannot be guessed by brute force.
46. As the shop owner, I want failed sign-ins and reset requests not to reveal who works in the shop, so that outsiders cannot collect that information.
47. As the shop owner, I want a leaked database file not to give access to sessions or passwords, so that a lost backup is not a break-in.
48. As the shop owner, I want tokens, passwords and confirmation codes to be absent from the logs, so that access to logs does not give access to the system.
49. As a developer, I want to run the API locally without an email server or a Telegram bot, so that I can work on unrelated features.

## Implementation Decisions

### Access by default

- One authentication check runs before all routes except the public ones and the confirmation of a password reset. New routes are therefore protected without any action by their author.
- Without a session only `GET /health` and `POST /auth/login` are available. There is no self-registration: only an administrator can register employees.
- A password reset is a separate case, because an employee who forgot the password cannot have a session. `POST /auth/password-reset/confirm` requires a single-use reset code instead of a session. `POST /auth/password-reset/request` was removed, so it responds like any unknown address. This feature first made both endpoints public; the spec of `protected-password-recovery` replaced that decision.
- Without a valid session, every other address responds 401, including addresses that do not exist. With a session, an unknown address responds 404. The existing test that expects 404 for an anonymous request must be changed accordingly.
- A signed-in employee without the required role receives 403.
- Access depends only on the session and the role, not on contact confirmation. This feature first limited employees with unconfirmed contacts; the spec of `employee-administration` removed that limit.

### API contract

| Endpoint                               | Access                 | Success                               |
| -------------------------------------- | ---------------------- | ------------------------------------- |
| `GET /health`                          | public                 | unchanged                             |
| `POST /auth/login`                     | public                 | 200, current employee, session cookie |
| `POST /auth/logout`                    | any employee           | 204, cookie cleared                   |
| `GET /auth/me`                         | any employee           | 200, current employee                 |
| `POST /auth/contacts/:contact/code`    | any employee           | 202, code sent                        |
| `POST /auth/contacts/:contact/confirm` | any employee           | 200, current employee                 |
| `POST /auth/password`                  | any employee           | 204                                   |
| `POST /auth/password-reset/confirm`    | reset code             | 204                                   |
| `POST /employees`                      | administrator          | 201, new employee                     |
| `GET /employees`                       | administrator, manager | 200, one page of employees            |
| `PATCH /employees/:id/contacts`        | administrator          | 200, employee                         |
| `POST /employees/:id/deactivate`       | administrator          | 200, employee                         |
| `POST /employees/:id/activate`         | administrator          | 200, employee                         |

- Sign-in accepts two fields: `login`, which is a username, email or phone number, and `password`.
- `:contact` is `email` or `phone`. Any other value responds 404.
- Every representation of an employee shows whether the email and the phone number are confirmed. Password hashes are never part of a response.
- Errors keep the current shape, `{ error: { message } }`. Validation errors respond 400 and add `error.fields`, which maps a field name to its message.
- A taken username, email or phone number responds 409 with the same `error.fields`.
- `GET /employees` takes `page` (default 1) and `limit` (default 20, at most 100) and returns `employees`, `page`, `limit` and `total`. The order is the order of registration.
- An administrator who deactivates themselves receives 409. An unknown employee responds 404.
- Deactivating a deactivated employee, or activating an active one, succeeds and changes nothing.
- A password change takes two fields: `currentPassword` and `newPassword`.
- A wrong current password during a password change responds 400 with `error.fields`, not 401, because 401 means that the session is not valid. The message for `currentPassword` is `Incorrect password`.
- An invalid, used or expired reset code responds 401 with one common message.

### Data model

> **Changed later:** the exemption from contact confirmation was removed, see the spec of `employee-administration`. Reset codes replaced the reset tokens, see the spec of `protected-password-recovery`.

- **Employee**: id, first name, last name, username, email, phone number, role, password hash, creation time, the times when the email and the phone number were confirmed, whether access is exempt from contact confirmation, and deactivation time. The exemption is set only by the first administrator command. A confirmation time is empty while the contact is unconfirmed; the deactivation time is empty while the employee is active.
- **Session**: token hash, employee, creation time, expiry time.
- **Password reset**: token hash, employee, expiry time. An employee has at most one.
- **Telegram chat**: phone number, chat. A phone number has at most one chat, and a chat has at most one phone number. It does not reference an employee, because the contact of an employee can be corrected after the number was shared.
- **Confirmation code**: employee, contact type, the contact value it was sent to, code hash, failed attempts, expiry time. An employee has at most one per contact type.
- Username, email and phone number are each required and unique. The database enforces uniqueness, because a check in code alone allows two simultaneous registrations.
- Sessions, password resets and confirmation codes reference the employee through foreign keys.
- The role is `administrator`, `manager` or `worker`. An employee has exactly one.
- The database is SQLite with Drizzle. Migrations are generated and applied with the existing commands. The server does not apply them at startup.

### Identifiers

- Usernames and emails are stored in lower case and compared in lower case.
- A username has 3 to 32 characters, starts with a Latin letter, and contains only Latin letters, digits, dots, underscores and hyphens. It therefore cannot be confused with an email or a phone number.
- Phone numbers are stored in E.164 format, for example `+380671234567`. Spaces, brackets and hyphens are removed. A number without `+` is rejected.

### Sessions

- A session is a random token recorded in the database, not a self-contained token such as a JWT. Deleting the record withdraws access immediately.
- The project has no cache such as Redis. Every authenticated request reads the session from the database, and sessions are not cached in memory, so a deleted session stops working at once.
- The token has at least 256 bits from a cryptographically secure random source. The client receives the token; the database stores only its SHA-256 hash.
- A session expires seven days after sign-in and is not extended by activity. The server checks the expiry on every request and does not rely on the cookie's lifetime.
- The cookie is `HttpOnly`, `SameSite=Lax`, valid for the whole site, and expires together with the session. It is `Secure` unless configuration turns that off.
- An employee may have any number of sessions. Signing out ends only the current one.
- A successful sign-in deletes all expired sessions.
- The client is a browser application on the same site, so CORS is not enabled.

### Deactivation

- Setting the deactivation time and deleting the employee's sessions, password reset and confirmation codes happen in one transaction.
- Password verification is asynchronous, so an employee can be deactivated, or their password can change, while they are signing in. When the session is created, the same transaction checks again that the employee is active and that the password hash is still the one that was verified. Otherwise the sign-in fails with the usual 401.
- The check on each request also requires the employee to be active.
- The deactivation transaction also checks that the acting administrator is still active and responds 401 otherwise. Without this check, two administrators who deactivate each other at the same moment could leave the shop with no active administrator.
- Activation clears the deactivation time and does not restore sessions. Confirmed contacts stay confirmed.
- The activation transaction makes the same check of the acting administrator. Without it, an administrator whose request was already in progress when they were deactivated could activate themselves again.
- Registration and contact correction make the same check in the transaction that writes the change. Registration hashes the password first, which leaves enough time for a deactivation. Without the check, a deactivated administrator could register another administrator and regain access.

### Contact confirmation

> **Changed later:** unconfirmed contacts do not limit access, see the spec of `employee-administration`. A confirmed phone number can be confirmed again with another Telegram account, and a changed contact withdraws only the reset code of that contact, see the spec of `protected-password-recovery`.

- Codes are sent when the signed-in employee requests them, not at registration. Registration therefore works without the email service and the Telegram bot.
- A code has 6 digits from a cryptographically secure random source, works once and expires after 10 minutes. A new request replaces the previous code.
- After 5 failed attempts the code is deleted. An invalid, used or expired code responds 400 with one common message.
- An employee may request 1 code per minute and 5 per hour for each contact. Above the limit the response is 429. The hour is the last 60 minutes, not a period that starts with the first request: otherwise almost twice as many codes could be sent within a few minutes.
- Only a hash of the code is stored. Six digits are easy to recover from a hash, so the real protection is the short lifetime, the attempt limit, and the need for that employee's session.
- A code confirms only the contact value it was sent to.
- A request for a contact that is already confirmed responds 409.
- Email and phone codes share one implementation. They differ in how the message is sent, and a phone code also needs a phone number shared with the Telegram bot.
- The response waits for the message to be accepted by the service. If the service refuses it or is unreachable, the response is 502 and the cause is logged.
- When the service for a contact is not configured, the server starts and logs a warning, and a request for a code responds 503.
- An administrator may change an employee's email, phone number, or both. A changed contact becomes unconfirmed, and its code is deleted. A changed email also deletes any password reset. A value equal to the current one changes nothing.
- An employee's sessions survive a contact change, but access is limited until the new contact is confirmed.
- The administrator created with the command starts with both contacts unconfirmed and confirms them with real codes, but their access is never limited. Administrators registered over the API are limited until they confirm, like everyone else.
- An employee can sign in with a contact that is not confirmed yet. The password is still required.

### Telegram

- Phone codes are sent by a Telegram bot with direct HTTPS requests to the Bot API, without an SDK.
- The original plan was SMS through Twilio. The project owner replaced it in ticket 08, because delivery must be completely free. A Twilio trial account sends only its own templates, so it cannot send our code, and a paid account charges for each SMS.
- Other messengers were rejected for the same reason: WhatsApp charges for authentication messages, Viber creates new bots only on commercial terms, and Telegram Gateway charges for each code.
- A bot cannot write to a phone number first. The employee opens the bot once and shares their number with its button. Until then a request for a phone code responds 409 with the address of the bot, and does not count towards the limits.
- The bot accepts only the sender's own contact: the user in the contact must be the sender, and the message must not be forwarded, because a forwarded contact can be out of date. The Telegram documentation does not promise that this proves ownership of the number.
- When an account shares another number, the old number loses its chat, because it could have passed to another person. When another account shares the same number, the code goes to that account.
- The bot works only in private chats and never reveals whether a number belongs to an employee.
- The server receives messages with long polling. A webhook was rejected because it needs a public HTTPS address. Only one server can poll a bot.

### Passwords

- A password has 12 to 128 characters, with no composition rules.
- Passwords are hashed with Argon2id through the `argon2` package. The implementation built into Node.js was rejected because it requires Node 24.7, and the project supports Node 22.
- A password change deletes the employee's other sessions and any password reset.
- A password change refuses a new password that equals the current one: 400 with a message for `newPassword`.
- Wrong current passwords are limited to 10 per 15 minutes for an employee, across all of their sessions. Above the limit the response is 429. Without this limit, a person who finds an open session could guess the password. The limit is separate from the sign-in limits, and invalid requests and successful changes do not count.

### Sign-in protection

> **Changed later:** the public endpoint for reset requests was removed. The limits of a password reset are in the spec of `protected-password-recovery`.

- An unknown login, a wrong password and a deactivated employee produce the same 401 response. The reason is written only to the log.
- When the login is unknown, a password hash is still verified against a dummy value, so that response time does not reveal whether the employee exists.
- Failed sign-ins are limited to 10 per 15 minutes for a pair of IP address and normalized login, and to 100 per 15 minutes for an IP address. Above the limit the response is 429. Successful sign-ins do not count.
- Counters are kept in memory by `express-rate-limit` and are lost on restart. This is acceptable for a single server.
- Password reset requests use the same two limits, but every request counts.

### Password reset

> **Changed later:** the spec of `protected-password-recovery` replaced this section. An employee gets a reset code by email, in Telegram or from an administrator, and no public endpoint starts a reset.

- A request always responds 202, whether or not the email belongs to an active employee who confirmed it. The response does not wait for the email to be sent, so its timing reveals nothing. Sending failures are logged.
- Deactivated employees, unknown addresses and unconfirmed addresses receive no email. Sending to an unconfirmed address could give access to a stranger when the address was mistyped at registration.
- The token is generated and stored like a session token, works once, and expires after one hour. A new request replaces the previous token.
- The email contains a link to a frontend page. The page address comes from configuration, and the token is added as a query parameter.
- Confirmation takes the token and the new password. It changes the password, deletes the token and deletes all of the employee's sessions in one transaction. It does not sign the employee in.
- Email is sent over SMTP with `nodemailer`.
- When SMTP is not configured, the server starts, logs a warning, and responds 503 to every reset request.
- All email and Telegram texts are in English, like the existing API messages.

### First administrator

- A command creates an administrator directly in the database. It works both from the source and from the compiled build.
- It uses the same creation logic and validation as registration.

### Configuration

> **Changed later:** `PASSWORD_RESET_URL` was removed, see the spec of `protected-password-recovery`.

New variables, validated at startup like the existing ones and documented in the README and in the example environment file:

| Variable                                      | Default | Meaning                                                                                         |
| --------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------- |
| `COOKIE_SECURE`                               | `true`  | Send the session cookie only over HTTPS                                                         |
| `TRUST_PROXY`                                 | `0`     | Number of reverse proxies in front of the API                                                   |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`         | none    | Email server and sender address                                                                 |
| `SMTP_USER`, `SMTP_PASSWORD`                  | none    | Email server credentials, optional but only as a pair                                           |
| `PASSWORD_RESET_URL`                          | none    | Frontend page that the reset link opens; added in ticket 09 and required with SMTP from then on |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | none    | Telegram bot that sends phone codes; both or none                                               |

Partial SMTP or Telegram configuration is a startup error.

### Logging

- The request log currently writes all headers. The `Cookie`, `Authorization` and `Set-Cookie` headers must be redacted.
- Passwords, tokens and confirmation codes are never logged.

### Service setup guide

> **Changed later:** the guide describes reset codes and has no link address, see the spec of `protected-password-recovery`.

- The project documentation gets a step-by-step guide in English for a person who has not used these services before. The README links to it.
- It covers the email server: what is needed from the provider, the variables, and how to find out why an email did not arrive.
- It covers Telegram: creating the bot, the variables, what an employee does in the bot, and how to find out why a code did not arrive.
- It ends with the live check from the testing decisions.
- Every provider step is checked against the current official documentation when the guide is written. The guide contains no real credentials, and explains that they belong only in the local environment file or the server's secret storage.
- The email part is delivered in ticket 06, the Telegram part in ticket 08, and the reset link address in ticket 09.

### Dependencies

- Runtime: `argon2`, `cookie-parser`, `express-rate-limit`, `nodemailer`.
- Telegram needs no package: Node.js has a built-in HTTP client.
- Development: `smtp-server` and the type packages for the libraries that need them.

### Delivery order

> **Changed later:** later features removed the access limit of ticket 08 and replaced the reset by a link of ticket 09, see the specs of `employee-administration` and `protected-password-recovery`.

One ticket per item, in the `issues` folder next to this spec:

- **01: Sign-in and protection by default.** Blocked by nothing.
- **02: Sign-in limits.** Blocked by 01.
- **03: Registration and employee list.** Blocked by 01.
- **04: Deactivation and activation.** Blocked by 03.
- **05: Password change.** Blocked by 01.
- **06: Email confirmation.** Blocked by 04.
- **07: Contact correction.** Blocked by 06.
- **08: Phone confirmation and access limit.** Blocked by 07.
- **09: Password reset.** Blocked by 02, 05, 07.
- **10: Registration by a deactivated administrator.** Blocked by 04.

Contact correction comes before the access limit, so that an employee with a mistyped contact is never locked out without a remedy.

## Testing Decisions

- A good test checks behavior that a client can observe: status, body, cookie, and the result of later requests. It does not query tables or call internal functions, so that the internals can change freely.
- Expiry of sessions, reset tokens and confirmation codes is tested by moving the clock in the test, not by waiting or by editing the database.

### Seams

> **Changed later:** the tests of a password reset read reset codes, not links, see the spec of `protected-password-recovery`.

Agreed with the project owner:

- **HTTP requests to the assembled application with a real SQLite file.** This is the main seam, and it already exists: the health and unknown-route tests work this way and are the model to follow. Test databases are prepared with the generated migrations, so the migrations are tested too. Hashing, sessions and phone number formatting have no separate unit tests.
- **A real SMTP server inside the test process**, built with `smtp-server`. The application sends email to it through `nodemailer`. Tests read the reset link and the email codes from the received messages and continue over HTTP.
- **A local HTTP server that stands in for Telegram**, for automated tests with test employees only. Tests share phone numbers through it, read codes from the messages it receives, and never contact Telegram. The address of the Bot API is passed to the bot when it is created, not read from the environment.

Supporting entry points:

- Tests create the first administrator with the same function as the command. Other employees are registered over HTTP once that endpoint exists.
- Configuration is tested directly, like the existing configuration tests.

### Live check

> **Changed later:** an employee has access before confirming contacts, see the spec of `employee-administration`. A password is reset with a code, not a link, see the spec of `protected-password-recovery`.

Automated tests do not prove that the real services are configured correctly. Real employees, including the first administrator, always confirm their contacts through the real email server and Telegram bot; there is no test mode in the running application.

After the services are configured, a person performs this check once in each environment and records the result in the ticket:

1. The first administrator requests both codes, receives a real email and a real Telegram message, and confirms both contacts.
2. A real employee is registered, is refused access, confirms both contacts, and gains access.
3. After password reset is delivered, one of them resets their password with the link from a real email.

Ticket 06 also needs the email half of check 1. Ticket 08 is complete after check 1, because the project owner decided to skip check 2 there. Ticket 09 is complete only after check 3.

### Coverage

> **Changed later:** the tests of the limit for unconfirmed contacts and of reset tokens were replaced, see the specs of `employee-administration` and `protected-password-recovery`.

Behavior that must be covered:

- Protection: anonymous requests to existing and unknown addresses respond 401; the public endpoints do not; each role is refused where the table above says so.
- Sign-in with each of the three identifiers, including different letter case and phone formatting.
- The same response for an unknown login, a wrong password and a deactivated employee.
- Cookie attributes, with `Secure` on and off.
- A session stops working after sign-out, seven days, deactivation, a password change in another session, and a password reset.
- An activated employee can sign in again, but the old cookie stays invalid.
- Two administrators who deactivate each other at the same time: one of them stays active.
- An administrator who is deactivated while their request is in progress cannot activate or register an employee, or correct a contact: the response is 401 and nothing changes.
- Limits: the eleventh failed attempt responds 429, and another employee on the same IP address can still sign in.
- Confirmation: an employee with an unconfirmed contact is refused everywhere except the listed endpoints; access opens only after both contacts are confirmed; the command's administrator starts unconfirmed, is not limited, and can confirm both contacts.
- Codes: single use, expiry, replacement by a newer code, deletion after five failed attempts, request limits, 502 when the service refuses the message, 503 without configuration, 409 for a phone number that was not shared with the bot.
- A corrected contact must be confirmed again, and a code sent to the old value does not confirm the new one.
- Reset tokens: single use, expiry, and replacement by a newer request; no email for unknown or deactivated employees or unconfirmed addresses; 503 without SMTP.
- Logs contain neither the session token, the password nor the codes.

## Out of Scope

> **Changed later:** an administrator can change an employee's role, name and username, see the spec of `employee-administration`. An administrator can also issue a reset code, and no page for a reset link is needed, see the spec of `protected-password-recovery`.

- Self-registration and invitations.
- Changing an employee's role, name or username after registration.
- Changing one's own email or phone number without an administrator's access.
- Deleting employees.
- Password reset by an administrator, and a forced password change after the first sign-in.
- Two-factor authentication and external identity providers.
- A list of active sessions, and "sign out everywhere".
- Role permissions for stock features. Until those features exist, a manager differs from a worker only in access to the employee list.
- Phone confirmation without Telegram: by SMS, WhatsApp or Viber.
- The frontend, including the page that the reset link opens.
- CORS and clients on another site.
- Rate limits shared between several servers.

## Further Notes

> **Changed later:** unconfirmed contacts do not limit access, see the spec of `employee-administration`. An employee without a confirmed contact can get a reset code from an administrator, see the spec of `protected-password-recovery`.

- Until ticket 09 is delivered, a forgotten password can only be handled manually on the server.
- Employees registered before ticket 08 is delivered must confirm their contacts once it is.
- If email or Telegram stops working, new employees cannot finish confirmation. Employees who are already confirmed, and administrators created with the command, are not affected.
- An administrator created with the command cannot reset a forgotten password by email until their email is confirmed.
- An administrator registered over the API who changes their own contacts is limited until they confirm them. If they are the only administrator and the service does not work, access is regained with the first administrator command.
- An employee without a Telegram account on their phone number cannot confirm it. Only the first administrator command gives access without confirmation.
- `TRUST_PROXY` must match the real deployment. If it is too low, all employees share the proxy's address and its limit. If it is too high, a client can forge its address and avoid the limit.
- Two active administrators can each deactivate the other, but not both: the first deactivation ends the other administrator's session, and the transaction rejects a request that was already in progress.
