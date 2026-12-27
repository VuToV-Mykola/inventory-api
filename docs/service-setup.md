# Service setup

The API sends confirmation codes through an external email service. This guide sets it up from the beginning. The API also starts without it, but then employees cannot confirm their email address.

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

The API does not contact the email server at startup. A wrong password is noticed only when the first code is requested.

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

After a 502, find `Confirmation code was not sent` in the log. The `reason` field has the answer of the email server:

| In the log                                      | What to do                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------- |
| `535`, `Username and Password not accepted`     | Check `SMTP_USER` and create a new app password.                                |
| `534`, `Application-specific password required` | Use an app password instead of the password of the account.                     |
| `550`, `Daily user sending limit exceeded`      | Wait until the limit ends, up to 24 hours.                                      |
| `ENOTFOUND`                                     | Check the spelling of `SMTP_HOST`.                                              |
| `ECONNREFUSED`, `timeout`                       | Check `SMTP_PORT`, and whether the network or the hosting blocks outgoing SMTP. |

Sources: [2-Step Verification](https://support.google.com/accounts/answer/185839), [app passwords](https://support.google.com/accounts/answer/185833), [Gmail server settings](https://support.google.com/mail/answer/7104828), [sending limits](https://support.google.com/mail/answer/22839), [SMTP errors](https://knowledge.workspace.google.com/admin/support/troubleshooting/gmail-smtp-errors-and-codes).

## Live check

Automated tests do not contact the real service. After the setup, check it once in each environment:

1. Sign in as the first administrator.
2. Request a code with `POST /auth/contacts/email/code`: 202, and a real email arrives.
3. Send the code to `POST /auth/contacts/email/confirm`: 200, and `emailConfirmed` is `true`.
4. Record the date, the environment and the result in the ticket.
