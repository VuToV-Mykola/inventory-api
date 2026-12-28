# 04: Receive a reset code in Telegram

**What to build:** An employee with a confirmed phone number sends `/reset` to the Telegram bot in a private chat, shares their own number, receives a reset code there, and sets a new password through the API. Only the Telegram account with which they confirmed the number receives it.

**Blocked by:** 01 (Reset a password with a code from an administrator).

**Status:** ready-for-agent

Telegram account of a confirmed number:

- [ ] Confirmation of a phone number records the Telegram account to which the confirmation code was really sent, also when another account shares the number before the confirmation.
- [ ] Sharing a number links the chat for confirmation codes as before, and does not change the recorded account.
- [ ] A request for a confirmation code for a confirmed phone number responds 409 only when the linked account is the recorded one. When it differs or none is recorded, the employee can confirm the number again, and `phoneConfirmed` stays `true` meanwhile.
- [ ] An employee who confirmed the number before this feature can sign in, confirm it again and then use `/reset`. The migration keeps all present data.

Requests:

- [ ] `/reset` in a private chat opens a window of 10 minutes and shows the button that shares the number. The first own contact card in the window is the request and closes it.
- [ ] Without `/reset`, or after the window closed, a shared number only links the chat.
- [ ] A forwarded card, someone else's card, a group chat and a message older than 15 minutes by its `date` create no code.
- [ ] The code goes only to an active employee, whatever the role, with this confirmed number and the recorded account.
- [ ] An unknown number, an unconfirmed one, a deactivated employee and another Telegram account receive the same neutral answer with the advice to ask an administrator.
- [ ] A new request replaces only the phone code. A changed phone number and a confirmation with another account withdraw it, also when this happens while the new password is being hashed.
- [ ] An employee gets at most 1 attempt per minute and 5 per hour, counted separately from the other limits. A failed attempt counts. Above the limit the bot asks to try again later.

Repeated updates:

- [ ] The exact `update_id` of a handled message is kept for 48 hours for each bot, in the same transaction as the code. The same update never creates two codes, also after a restart.
- [ ] A new update with a smaller id after a long pause is handled. Polling begins without an offset at the start and after 24 hours without updates.
- [ ] A message whose handling fails does not stop the bot and is not repeated without end.

Checks and documents:

- [ ] One test covers the whole path over the API: an employee with only a confirmed phone number receives a code and sets a password (204), the old session gets 401 and the new password 200. An employee without confirmed contacts receives the neutral answer.
- [ ] The tests use the local server in place of Telegram, a real SQLite database and a controlled time. The present tests of phone confirmation pass, except for the new rule for a confirmed number.
- [ ] The log records an issued code, and for a refusal or a failure only its category. It never contains a code, a phone number, the bot token or a raw error of Telegram.
- [ ] No webhook, SMS or public endpoint is added.
- [ ] The README and the service setup guide describe `/reset`, the repeated confirmation and what to do when no code arrives. The guide has a manual check with a real bot.
