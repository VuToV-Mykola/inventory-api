# A password reset starts outside HTTP

An employee who forgot their password has no session, so a reset over HTTP needs a public endpoint that anyone can call. We removed it. An employee asks for a reset code by email to the service mailbox, in a private chat with the Telegram bot, or from an administrator, and an administrator can also reset their password on the server. HTTP only accepts a code that was already issued. We chose this because the API then has no public endpoint that starts a reset, and no page of a frontend is needed to finish one.

## Considered Options

- **Public endpoint that sends a link**: the usual way, and it was the first version. It needs a public page for the link, and outsiders can call it to send emails to employees.
- **Only an administrator resets passwords**: the simplest, but every forgotten password then needs an administrator, and a shop with one administrator has nobody to help them.
- **Telegram webhook or SMS**: a webhook is another public address, and SMS needs a paid service.

## Consequences

- The API reads a mailbox over IMAP, so it depends on a service that it did not need before. Without IMAP or Telegram, that way to ask for a code is not available, and the rest of the API works.
- The sender address of an email is easy to forge. It only helps to find the employee: the code goes to the confirmed address on record, never to the address that asked.
- The same email or Telegram message can be delivered twice, so the API must remember in the database what it has already handled.
