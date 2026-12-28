# Service setup

The API sends confirmation codes by email and through a Telegram bot. Both also deliver reset codes for forgotten passwords. To give them by email, the API also reads a mailbox. This guide sets up everything from the beginning. The API also starts without them, and employees can do their daily work, but then they cannot confirm their contacts. A password reset with a code from an administrator needs neither service.

Keep real credentials only in the local `.env` file or in the secret storage of the server. Do not commit them, and do not send them in messages.

## Email

The API works with any email server that accepts messages over SMTP. The steps below use a personal Gmail account, which needs no domain of your own. They were checked against the Google documentation on 27 December 2026.

### What you need from the provider

| Value                   | Variable        | Gmail                      |
| ----------------------- | --------------- | -------------------------- |
| Server name             | `SMTP_HOST`     | `smtp.gmail.com`           |
| Port                    | `SMTP_PORT`     | `587`                      |
| Sender address          | `SMTP_FROM`     | the address of the account |
| User name               | `SMTP_USER`     | the address of the account |
| Password for the server | `SMTP_PASSWORD` | an app password, see below |

The first three variables are required together. `SMTP_USER` and `SMTP_PASSWORD` are optional, but only as a pair. If some of them are missing, the server does not start and names the missing variable.

On port 465 the connection is encrypted from the start. On any other port the API switches to encryption with STARTTLS. When a password is configured and the server does not offer STARTTLS, the API sends nothing, because the password would be readable on the way.

### Prepare the Gmail account

Use a separate account for the shop, not someone's private one. A work or school account may not offer app passwords.

1. Open your Google Account and select **Security & sign-in**.
2. Under **How you sign in to Google**, select **Turn on 2-Step Verification** and follow the steps on the screen. App passwords are available only with 2-Step Verification.
3. Open <https://myaccount.google.com/apppasswords> and create an app password. If the page asks for a name, choose one that you will recognize later, for example `Inventory API`.
4. Copy the 16-character password at once. Google shows it only once.

If the app passwords page is not available, the account has 2-Step Verification only with security keys, belongs to an organization, or uses Advanced Protection.

Google revokes all app passwords when the password of the account changes. Create a new one after that.

Gmail limits sending to 500 emails a day. Above the limit it refuses messages for 1 to 24 hours.

### Configure the API

1. Copy `.env.example` to `.env` if you do not have it yet.
2. Set the five variables. Type the app password without spaces:

   ```sh
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_FROM=shop@example.com
   SMTP_USER=shop@example.com
   SMTP_PASSWORD=your-app-password
   ```

3. Restart the server. The warning `SMTP is not configured` must be gone from the log.

The API does not contact the email server at startup. A wrong password is noticed only when the first code is sent.

### Find out why an email did not arrive

Look at the response to `POST /auth/contacts/email/code` first:

| Response | Meaning                                                                                        |
| -------- | ---------------------------------------------------------------------------------------------- |
| 202      | The email server accepted the message. Check the spam folder and the address of the employee.  |
| 409      | The email address is already confirmed. No code is needed.                                     |
| 429      | Too many requests: 1 per minute and 5 per hour. Wait for the time in the `Retry-After` header. |
| 502      | The email server refused the message or did not answer in time. The log has the cause.         |
| 503      | SMTP is not configured.                                                                        |

A 202 does not prove delivery. If the address does not exist, look for a delivery failure message in the mailbox of the sender.

After a 502, find `Confirmation code was not sent` in the log. Its `reason` field has the answer of the email server:

| In the log                                      | What to do                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------- |
| `535`, `Username and Password not accepted`     | Check `SMTP_USER` and create a new app password.                                |
| `534`, `Application-specific password required` | Use an app password instead of the password of the account.                     |
| `550`, `Daily user sending limit exceeded`      | Wait until the limit ends, up to 24 hours.                                      |
| `ENOTFOUND`                                     | Check the spelling of `SMTP_HOST`.                                              |
| `ECONNREFUSED`, `timeout`                       | Check `SMTP_PORT`, and whether the network or the hosting blocks outgoing SMTP. |

Sources: [2-Step Verification](https://support.google.com/accounts/answer/185839), [app passwords](https://support.google.com/accounts/answer/185833), [Gmail server settings](https://support.google.com/mail/answer/7104828), [sending limits](https://support.google.com/mail/answer/22839), [SMTP errors](https://knowledge.workspace.google.com/admin/support/troubleshooting/gmail-smtp-errors-and-codes).

## Mailbox for password reset

An employee who forgot their password sends an email with the subject `RESET` to the service mailbox, and the API answers with a reset code. The API reads this mailbox over IMAP and sends the code with the SMTP settings above, so set up [Email](#email) first. Without the mailbox, confirmation codes still work. The Gmail values were checked against the Google documentation on 28 December 2026.

| Value                    | Variable        | Gmail                                  |
| ------------------------ | --------------- | -------------------------------------- |
| Server name              | `IMAP_HOST`     | `imap.gmail.com`                       |
| Port                     | `IMAP_PORT`     | `993`                                  |
| User name                | `IMAP_USER`     | the address of the account             |
| Password for the mailbox | `IMAP_PASSWORD` | an app password, also the one for SMTP |

All four variables are required together, and they need `SMTP_HOST`, `SMTP_PORT` and `SMTP_FROM`. Otherwise the server does not start and names the missing variables. The mailbox may be the one that sends the codes or another one.

The connection is encrypted from the first byte, and the certificate must be valid for `IMAP_HOST`. STARTTLS, usually on port 143, is not supported.

The API opens only the inbox, read-only. It reads the headers of new emails, not their text, and does not mark, move or delete anything, so people can use the same mailbox for other work.

### Configure the mailbox

1. Set the four variables in `.env`. Type the app password without spaces:

   ```sh
   IMAP_HOST=imap.gmail.com
   IMAP_PORT=993
   IMAP_USER=shop@example.com
   IMAP_PASSWORD=your-app-password
   ```

2. After an update of the API, apply the migrations with `npm run db:migrate`.
3. Restart the server. The warning `IMAP is not configured` must be gone from the log.
4. Wait a minute. The log must not have `Mailbox was not checked`.
5. Tell the employees the address of the mailbox.

The first check only remembers the end of the mailbox, so earlier emails give no codes. The same happens when the mail server numbers its emails again.

### Find out why a reset code did not arrive by email

An employee receives no answer when a code is refused. Check these points first:

- The subject is exactly `RESET`, and the email was sent from the address in the employee's record.
- The request is in the inbox of the service mailbox. The API does not read the spam folder.
- The code is not in the spam folder of the employee.
- No earlier code by email is still valid. Codes from an administrator or the bot do not matter here. A code lives for 15 minutes: the employee uses it, or waits until it expires and asks again.

If this does not help, an administrator can issue a code. The log never contains the address, the code or the answer of the email service. Find the message and its `reason`. `employeeId` is there when it is known:

| Message and `reason`                                                       | What it means                                                                                         |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `Mailbox was not checked`, `login failed`                                  | Check `IMAP_USER` and create a new app password.                                                      |
| `Mailbox was not checked`, `mailbox not available`                         | `errorCode` has the cause, see below. The API tries again within a minute.                            |
| `Mailbox was not checked`, `unexpected failure`                            | Check the database file, the migrations and the free space on the disk.                               |
| `Reset code refused`, `unknown sender`                                     | No employee has this address. Compare it with the record.                                             |
| `Reset code refused`, `unconfirmed address`                                | The employee signs in with a code from an administrator and confirms the address.                     |
| `Reset code refused`, `deactivated employee`                               | An administrator returns the access first.                                                            |
| `Reset code refused`, `valid code`                                         | The employee already has a code that works.                                                           |
| `Reset code refused`, `minute limit` or `hour limit`                       | Too many requests: 1 per minute and 5 per hour.                                                       |
| `Reset code refused`, `old email`                                          | The email waited longer than 15 minutes, for example while the server was stopped.                    |
| `Reset code refused`, `automatic email`, `own address` or `unclear sender` | The email is not from one person, or it is from an address of the shop.                               |
| `Reset code was not sent`, `not accepted`                                  | The email server refused the code or was not available. Check the SMTP settings, see [Email](#email). |
| `Reset code was not sent`, `unknown result`                                | The connection was lost while sending. The code may still arrive.                                     |

| `errorCode`                       | What to do                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------ |
| `ENOTFOUND`                       | Check the spelling of `IMAP_HOST`.                                                   |
| `ECONNREFUSED`, `CONNECT_TIMEOUT` | Check `IMAP_PORT`, and whether the network or the hosting blocks outgoing IMAP.      |
| a code with `CERT`                | The certificate is not valid for `IMAP_HOST`. Use the server name from the provider. |
| a code with `ERR_SSL`             | The port does not start with TLS. Use the port for IMAP over TLS, usually 993.       |

Sources: [Gmail IMAP and SMTP](https://developers.google.com/workspace/gmail/imap/imap-smtp), [IMAP in Gmail](https://support.google.com/mail/answer/7126229).

## Telegram

Phone codes and reset codes in Telegram are sent by a bot of your own. Without it, employees can neither confirm a phone number nor ask for a reset code in Telegram. Telegram does not charge for bots. The steps were checked against the Telegram documentation on 27 December 2026.

Every employee needs a Telegram account on the phone number that is in their record. A bot cannot write to a phone number first, so each employee opens the bot once and shares their number.

### Create the bot

1. Open a chat with [@BotFather](https://t.me/BotFather) in Telegram.
2. Send `/newbot` and follow the steps. Choose a name that employees will recognize, and a username. The username has 5 to 32 Latin letters, digits and underscores, and ends in `bot`.
3. Copy the token that BotFather sends. It looks like `110201543:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw`.

Treat the token like a password: whoever has it controls the bot. If it leaks, send `/token` to BotFather to generate a new one.

### Configure the bot

1. Set both variables in `.env`. The username has no `@`:

   ```sh
   TELEGRAM_BOT_TOKEN=your-bot-token
   TELEGRAM_BOT_USERNAME=your_shop_bot
   ```

2. Restart the server. The warning `Telegram is not configured` must be gone from the log.
3. Open the bot and send `/start`. It must answer with the button **Share my phone number**.

Use a separate bot for each environment, because only one server can receive the messages of a bot. The server must be able to open HTTPS connections to `api.telegram.org`. It does not need a public address.

### What an employee does

1. Open `https://t.me/` followed by the username of the bot, and press **Start**.
2. Press **Share my phone number** and agree. The bot answers that the number is linked.
3. Request the phone code in the API and enter the code from the chat.

The bot accepts only the employee's own number, not a contact from the address book. After an administrator changes the phone number, the employee shares the new one from the Telegram account that uses it.

The API records the Telegram account that received the confirmation code. Only this account can receive a reset code. An employee signs in and repeats the steps above from the right account in two cases:

- They have a new Telegram account on the same number.
- They confirmed the number before the API recorded Telegram accounts.

### Reset a forgotten password

An employee with a confirmed phone number does this without an administrator:

1. Send `/reset` to the bot in a private chat.
2. Press **Share my phone number** within 10 minutes and agree.
3. Send the code from the chat with a new password to `POST /auth/password-reset/confirm`, see [Password reset](../README.md#password-reset). The code works for 15 minutes.

### Find out why a Telegram code did not arrive

Look at the response to `POST /auth/contacts/phone/code` first:

| Response | Meaning                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------ |
| 202      | Telegram accepted the message. Check the chat with the bot in the account that shared the number last. |
| 409      | The number is already confirmed with this account, or not shared yet. The message says which.          |
| 429      | Too many requests: 1 per minute and 5 per hour. Wait for the time in the `Retry-After` header.         |
| 502      | Telegram refused the message or did not answer in time. The log has the cause.                         |
| 503      | The bot is not configured.                                                                             |

If the employee shared the number but the message still asks for it, compare the phone number in their record with the number of their Telegram account.

After a 502, find `Confirmation code was not sent` in the log. If the bot does not answer at all, find `Telegram messages were not received`. The Telegram documentation does not list the errors, so the codes below are the usual ones, not confirmed by it:

| In the log                             | What to do                                                                                                       |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `401`                                  | The token is wrong or was replaced. Check `TELEGRAM_BOT_TOKEN`.                                                  |
| `403`                                  | The employee blocked the bot. They unblock it and request a new code.                                            |
| `409`                                  | Another server uses the same bot, or the bot has a webhook. Stop the other server, or call `deleteWebhook` once. |
| `429`                                  | Too many messages in a short time. Try again later.                                                              |
| `ENOTFOUND`, `ECONNREFUSED`, `timeout` | Check whether the network or the hosting blocks `api.telegram.org`.                                              |

### Find out why a reset code did not arrive

| The bot answers                             | What to do                                                                                            |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `A reset code cannot be sent to this chat.` | Ask an administrator for a code. The log has the reason, see below.                                   |
| `Too many requests.`                        | Wait, then send `/reset` again: 1 request per minute and 5 per hour.                                  |
| `Your phone number is linked.`              | The 10 minutes ended, or the server restarted. Send `/reset` and share the number again.              |
| `This is not your own phone number.`        | Use the button of the bot, not a contact from the address book.                                       |
| nothing                                     | Wait a minute and send `/reset` again. If this does not help, ask an administrator and check the log. |

The bot ignores `/reset` in a group and a message that waited longer than 15 minutes, for example while the server was stopped.

The log never contains the phone number, the code or the answer of Telegram. Find the message and its `reason`. `employeeId` is there when it is known:

| Message and `reason`                                         | What it means                                                                                   |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `Reset code refused`, `unknown phone number`                 | No employee has this number. Compare it with the record.                                        |
| `Reset code refused`, `unconfirmed phone number`             | The employee signs in with a code from an administrator and confirms the number.                |
| `Reset code refused`, `another Telegram account`             | The number was confirmed with another account, or before accounts were recorded. Confirm again. |
| `Reset code refused`, `deactivated employee`                 | An administrator returns the access first.                                                      |
| `Reset code refused`, `minute limit` or `hour limit`         | Too many requests.                                                                              |
| `Password reset message was not sent`, `sending failure`     | Telegram refused the message or did not answer. The employee may have blocked the bot.          |
| `Password reset message was not handled`, `database failure` | Check the database file and the free space on the disk.                                         |

Sources: [introduction to bots](https://core.telegram.org/bots), [BotFather](https://core.telegram.org/bots/features#botfather), [Bot API](https://core.telegram.org/bots/api), [bots FAQ](https://core.telegram.org/bots/faq).

## Live check

Automated tests do not contact the real services. After the setup, a person checks them once in each environment.

The first administrator:

1. Sign in as the first administrator.
2. Request a code with `POST /auth/contacts/email/code`: 202, and a real email arrives.
3. Send the code to `POST /auth/contacts/email/confirm`: 200, and `emailConfirmed` is `true`.
4. Share the phone number with the bot, then request a code with `POST /auth/contacts/phone/code`: 202, and a real Telegram message arrives.
5. Send the code to `POST /auth/contacts/phone/confirm`: 200, and `phoneConfirmed` is `true`.

A registered employee, whose email address and phone number differ from the administrator's:

1. Register a real employee with the role `manager` and sign in as them.
2. Request `GET /employees` before confirming any contact: 200.
3. Confirm the email address and the phone number in the same way as the administrator: 200 for both.

Password reset, for the registered employee:

1. Sign in as the employee and keep the cookie.
2. As the administrator, request a code with `POST /employees/:id/password-reset`: 201.
3. Send the code in the header `Authorization: Bearer <code>` and a new password as `newPassword` to `POST /auth/password-reset/confirm`: 204. Repeat the request: 401.
4. Request `GET /auth/me` with the old cookie: 401. Sign in with the new password: 200.

Password reset by email, for the same employee with a confirmed email address:

1. Sign in as the employee and keep the cookie.
2. Send an email with the subject `RESET` from the address in the record to the service mailbox. Within about a minute a real email with a reset code arrives.
3. Look at the request in the service mailbox: it is still in the inbox and unread.
4. Send the request again at once: no second code arrives, and the log has `Reset code refused` with `valid code`.
5. Send the code and a new password to `POST /auth/password-reset/confirm`: 204. Repeat the request: 401.
6. Request `GET /auth/me` with the old cookie: 401. Sign in with the new password: 200.
7. Send an email with the subject `RESET` from an address that no employee has: no answer arrives.
8. Restart the server and wait a minute: no code arrives for the earlier emails.

Password reset in Telegram, for the same employee with a confirmed phone number:

1. Sign in as the employee and keep the cookie.
2. Send `/reset` to the bot and share the number with the button: a real message with a reset code arrives.
3. Send the code and a new password to `POST /auth/password-reset/confirm`: 204. Repeat the request: 401.
4. Request `GET /auth/me` with the old cookie: 401. Sign in with the new password: 200.
5. Share the number without `/reset`: the bot answers that it is linked, and no code arrives.
6. Send `/reset` from a Telegram account of another person and share their number: the bot advises to ask an administrator.

Record the date, the environment and the result in the ticket.
