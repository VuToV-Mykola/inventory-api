# Service setup

The API sends confirmation codes by email and through a Telegram bot, and password reset links by email. This guide sets up both from the beginning. The API also starts without them, but then employees cannot confirm their contacts or reset a forgotten password, and those registered over the API have no access to the rest of it.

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

The first three variables are required together, and with them `PASSWORD_RESET_URL`, see [The password reset page](#the-password-reset-page). `SMTP_USER` and `SMTP_PASSWORD` are optional, but only as a pair. If some of them are missing, the server does not start and names the missing variable.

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

### The password reset page

An employee who forgot the password receives an email with a link. The link opens a page of the frontend, not of the API. Set its address in `PASSWORD_RESET_URL`, for example `https://inventory.example.com/reset-password`. The value does not come from the email provider.

- The address starts with `https://`. Use `http://` only for local development, because whoever sees the link can set a new password.
- The API adds the token as a query parameter: `https://inventory.example.com/reset-password?token=...`. Parameters that the address already has are kept.
- The page reads `token` from its address, asks for a new password, and sends both to `POST /auth/password-reset/confirm` as `token` and `newPassword`.

The API does not check that the page exists. Until the frontend has it, copy the token from the link and send the request yourself.

### Configure the API

1. Copy `.env.example` to `.env` if you do not have it yet.
2. Set the six variables. Type the app password without spaces:

   ```sh
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_FROM=shop@example.com
   SMTP_USER=shop@example.com
   SMTP_PASSWORD=your-app-password
   PASSWORD_RESET_URL=https://inventory.example.com/reset-password
   ```

3. Restart the server. The warning `SMTP is not configured` must be gone from the log.

The API does not contact the email server at startup. A wrong password is noticed only when the first code or reset link is sent.

### Find out why an email did not arrive

For a confirmation code, look at the response to `POST /auth/contacts/email/code` first:

| Response | Meaning                                                                                        |
| -------- | ---------------------------------------------------------------------------------------------- |
| 202      | The email server accepted the message. Check the spam folder and the address of the employee.  |
| 409      | The email address is already confirmed. No code is needed.                                     |
| 429      | Too many requests: 1 per minute and 5 per hour. Wait for the time in the `Retry-After` header. |
| 502      | The email server refused the message or did not answer in time. The log has the cause.         |
| 503      | SMTP is not configured.                                                                        |

A 202 does not prove delivery. If the address does not exist, look for a delivery failure message in the mailbox of the sender.

A request for a password reset responds 202 even when no email is sent, so that outsiders cannot find out who works in the shop. Look in the log instead:

| In the log                         | Meaning                                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `Password reset link not created`  | No email was sent. `reason` says why: the email is unknown or not confirmed, or the employee is deactivated. |
| `Password reset link was not sent` | The email server refused the message or did not answer in time. `reason` has its answer.                     |
| `Password reset request failed`    | An error in the API or its database, not in the email server.                                                |
| none of them                       | The email server accepted the message. Check the spam folder.                                                |

After a 502, find `Confirmation code was not sent` in the log. For that message and for `Password reset link was not sent`, the `reason` field has the answer of the email server:

| In the log                                      | What to do                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------- |
| `535`, `Username and Password not accepted`     | Check `SMTP_USER` and create a new app password.                                |
| `534`, `Application-specific password required` | Use an app password instead of the password of the account.                     |
| `550`, `Daily user sending limit exceeded`      | Wait until the limit ends, up to 24 hours.                                      |
| `ENOTFOUND`                                     | Check the spelling of `SMTP_HOST`.                                              |
| `ECONNREFUSED`, `timeout`                       | Check `SMTP_PORT`, and whether the network or the hosting blocks outgoing SMTP. |

Sources: [2-Step Verification](https://support.google.com/accounts/answer/185839), [app passwords](https://support.google.com/accounts/answer/185833), [Gmail server settings](https://support.google.com/mail/answer/7104828), [sending limits](https://support.google.com/mail/answer/22839), [SMTP errors](https://knowledge.workspace.google.com/admin/support/troubleshooting/gmail-smtp-errors-and-codes).

## Telegram

Phone codes are sent by a Telegram bot of your own. Telegram does not charge for bots. The steps were checked against the Telegram documentation on 27 December 2026.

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

### Find out why a Telegram code did not arrive

Look at the response to `POST /auth/contacts/phone/code` first:

| Response | Meaning                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------ |
| 202      | Telegram accepted the message. Check the chat with the bot in the account that shared the number last. |
| 409      | The phone number is already confirmed, or was not shared with the bot yet. The message says which.     |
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
2. Request `GET /employees`: 403 about unconfirmed contacts.
3. Confirm the email and request the list again: still 403.
4. Confirm the phone number and request the list again: 200.

Password reset, for an employee with a confirmed email:

1. Sign in and keep the cookie.
2. Send the email address to `POST /auth/password-reset/request`: 202, and a real email arrives. Its link opens the address from `PASSWORD_RESET_URL`.
3. Send the token from the link and a new password to `POST /auth/password-reset/confirm`: 204. Repeat the request: 400.
4. Request `GET /auth/me` with the old cookie: 401. Sign in with the new password: 200.

Record the date, the environment and the result in the ticket.
