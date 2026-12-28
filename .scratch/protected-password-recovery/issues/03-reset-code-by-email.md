# 03: Receive a reset code by email

**What to build:** An employee with a confirmed email address sends an email with the subject `RESET` to the service mailbox, receives a reset code at the address on record, and sets a new password through the API. The API reads the mailbox over IMAP and sends the code with the present SMTP settings.

**Blocked by:** 01 (Reset a password with a code from an administrator).

**Status:** ready-for-agent

Requests:

- [ ] A request is an email with the subject `RESET`, without regard to letter case and spaces around it. Only the necessary headers are read, not the text.
- [ ] The code goes only to the confirmed address on record of an active employee, whatever the role. The sender address only helps to find the employee, and `Reply-To` is never used.
- [ ] An unknown sender, an unconfirmed address and a deactivated employee receive nothing.
- [ ] Automatic emails, mailing lists, delivery failures and emails from the shop's own addresses are ignored.
- [ ] A request does not replace or extend an email code that is still valid. Codes issued in other ways stay as they are.
- [ ] A changed email address withdraws the email code, also when the change happens while the new password is being hashed.

Mailbox:

- [ ] `INBOX` is checked every 30 seconds, one check at a time, and opened read-only. Emails stay unread and in place.
- [ ] The position in the mailbox is kept for each mailbox and its `UIDVALIDITY`. It moves in the same transaction that creates the code, and also after an ignored email. Emails are handled in the order of UIDs.
- [ ] The same email never creates two codes, also after a restart. A failure before the commit leaves the email to be handled again.
- [ ] The first start and a new `UIDVALIDITY` begin at the end of the mailbox. After a stop, only emails that arrived at most 15 minutes ago by `INTERNALDATE` are handled.
- [ ] After an error the pause grows up to 60 seconds, and the rest of the API works. The server also stops cleanly during a check.

Sending:

- [ ] If the email server certainly did not accept the message, only the code of this attempt is withdrawn, and the next email can create a new one. If the result is unknown, the code stays valid. The API does not send again by itself.
- [ ] An employee gets at most 1 attempt per minute and 5 per hour, counted separately from the other limits. A failed attempt counts, and an email ignored because of a valid code does not.

Configuration:

- [ ] `IMAP_HOST`, `IMAP_PORT`, `IMAP_USER` and `IMAP_PASSWORD` are required together and need the SMTP settings. Otherwise the server does not start and names the missing variables.
- [ ] SMTP without IMAP still sends confirmation codes, and the log says at the start that a reset by email is not available.
- [ ] The connection uses TLS from the first byte and checks the certificate.
- [ ] `imapflow` 2.15.2 is the only new dependency.

Checks and documents:

- [ ] One test covers the whole path over the API: an employee with only a confirmed email address receives a code and sets a password (204), the old session gets 401 and the new password 200. An employee without confirmed contacts receives nothing.
- [ ] The tests use a fake mailbox, the local SMTP server, a real SQLite database and a controlled time. A separate test checks that the real adapter asks for read-only access, UIDs, `INTERNALDATE`, only the chosen headers, and TLS with a checked certificate.
- [ ] The log records an issued code, and for a refusal or a failure only its category. It never contains a code, an address, mailbox credentials or a raw error of the email service.
- [ ] The README, the service setup guide and the example configuration describe the mailbox, its settings and what to do when no code arrives. The guide has a manual check of a real mailbox.
