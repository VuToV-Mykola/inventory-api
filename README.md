# Inventory API

Inventory management API for a small shop. Employees can sign in, sign out, change or reset their password and confirm their contacts, and administrators register them, correct their data, change their roles and control their access. Administrators and managers add, correct, archive and restore products, administrators, managers and workers record receipts and issues, and every employee sees the products with their stock levels and history.

## Requirements

- Node.js 22.12 or newer
- npm

## Getting started

```sh
npm install
npm run db:migrate
npm run admin:create
npm run dev
```

`db:migrate` creates the tables. The server does not apply migrations itself, so run this command again after every update that adds one. `admin:create` adds the first administrator, see [First administrator](#first-administrator).

Then check that the server works:

```sh
curl -i http://localhost:3000/health
```

`GET /health` responds `200 {"status":"ok"}` when the server and the database work, and `503 {"status":"error"}` when the database is unavailable.

## API documentation

Swagger UI at `/docs` describes the operations of the API and sends requests to them. The same description is available as JSON at `/openapi.json`. Both need a session of any role and respond 401 without one.

The API has no sign-in page, so the first sign-in uses the browser console:

1. Start the server with `npm run dev`. If the browser does not keep the session cookie over plain HTTP, set `COOKIE_SECURE=false`, see [Configuration](#configuration).
2. Open `http://localhost:3000/health` in the browser.
3. Open the console of the developer tools on this page and run the command with your own login and password:

   ```js
   await fetch("/auth/login", {
     method: "POST",
     headers: { "Content-Type": "application/json" },
     body: JSON.stringify({ login: "<login>", password: "<password>" }),
   }).then((response) => response.status);
   ```

   `200` means that you are signed in.
4. Open `http://localhost:3000/docs`.

**Requests from Swagger UI are real and change real data.** They use your session and the permissions of your role. When the session ends, sign in again with `POST /auth/login` on the page.

The description is the file `docs/openapi.yaml`. The compiled server reads it too, so keep the `docs` folder next to `dist`. The server does not start when the file is missing or is not valid YAML.

## First administrator

Employees do not register themselves, so the first administrator is created on the server, after the migrations are applied:

| Where                    | Command                     |
| ------------------------ | --------------------------- |
| Source code              | `npm run admin:create`      |
| Compiled build (`dist/`) | `npm run admin:create:prod` |

The command needs an interactive terminal. It asks for the first name, last name, username, email, phone number and password, and asks again when a value is invalid or already taken. The password is not displayed and cannot be passed as an argument.

When nobody can sign in, do not create another administrator: [reset the password on the server](#reset-on-the-server).

## Authentication

| Endpoint                            | Access     | Success                               |
| ----------------------------------- | ---------- | ------------------------------------- |
| `POST /auth/login`                  | public     | 200, current employee, session cookie |
| `GET /auth/me`                      | signed in  | 200, current employee                 |
| `POST /auth/logout`                 | signed in  | 204, cookie cleared                   |
| `POST /auth/password`               | signed in  | 204                                   |
| `POST /auth/password-reset/confirm` | reset code | 204                                   |

`POST /auth/login` takes JSON with `login` (a username, email or phone number) and `password`. The session lasts seven days.

Failed sign-ins are limited per 15 minutes: 10 for one login from one IP address, and 100 from one IP address for all logins together. IPv6 addresses of one /56 network count as one address. Above a limit, sign-in responds 429 even with the correct password, and the `Retry-After` header gives the number of seconds to wait. The `RateLimit` and `RateLimit-Policy` headers describe the limits. Only 401 responses count as failed sign-ins. The counters are kept in memory, so a restart clears them.

`POST /auth/password` takes JSON with `currentPassword` and `newPassword`. The new password has 12 to 128 characters and must differ from the current one. The change ends all other sessions of the employee and keeps the one that made it. A wrong current password responds 400 and names the field in `error.fields`. After 10 wrong current passwords of one employee in 15 minutes, the endpoint responds 429 with the same headers as sign-in. This limit is separate from the sign-in limits.

Every address except `GET /health`, `POST /auth/login` and `POST /auth/password-reset/confirm`, which needs a [reset code](#password-reset), responds 401 without a session, including addresses that do not exist. With a session, an address that does not exist responds 404. New routers are protected when they are added in `src/app.ts` below `requireSession`.

### Changes during a request

Every write that depends on a role checks the session and the role again, in the same transaction. These are all the changes under [Employees](#employees), [Products](#products) and [Movements](#movements). If the session or the role changed while such a request was in progress:

- A session that ended for any reason, such as sign-out, deactivation, a password reset or expiry, responds 401, and nothing is written.
- A role that no longer allows the action responds 403, and nothing is written. If the new role still allows it, the request succeeds.

These responses come before 400, 404 and 409, also when the change happened while the request body was arriving. They do not show which usernames, contacts or product names are taken.

Writes that any signed-in employee can make for themselves, such as `POST /auth/password`, do not depend on a role and do not use this check.

In the code, a route whose write depends on a role takes its roles from `requireRole` and its body from `jsonFromAuthor`, and writes through `writeAsAuthor`. All three are in `src/features/auth/role-check.ts`.

### Password reset

An employee who forgot their password sets a new one with a reset code. No public endpoint starts a reset. An administrator issues the code, an employee with a confirmed email address asks for it with an email, see [Code by email](#code-by-email), or an employee with a confirmed phone number asks the bot for it, see [Code in Telegram](#code-in-telegram). An employee who asks an administrator needs no confirmed contact and chooses the new password themselves, so the administrator does not know it.

**Before issuing a code, the administrator must check who is asking, for example in person or in a call to a number that they already know. Whoever has the code can take over the employee's access, and the API cannot prove that the check was made.** Give the code only to the employee.

`POST /employees/:id/password-reset` takes no body and responds 201 with `code`, for example `7K3M-Q9XR-2FHT-W8PD`, and `expiresAt` (ISO 8601, UTC). The code is shown only once, and the response has the header `Cache-Control: no-store`. The employee may have any role, another administrator included. An unknown employee responds 404. The administrator's own record and a deactivated employee respond 409. There is no limit on the number of codes.

A code works once and for 15 minutes. Letter case and hyphens do not matter. The database keeps only its hash. These events withdraw a code earlier:

- A newer code that the employee gets in the same way, from an administrator or from the bot. An email does not replace an email code that is still valid.
- A password reset, a password change or the deactivation of the employee. A change of their role does not withdraw it.
- For a code by email, a change of the email address. For a code in Telegram, a change of the phone number or its confirmation with another Telegram account. A code from an administrator does not depend on the contacts.
- For a code from an administrator, the deactivation of the administrator who issued it, or the loss of their role. The code does not work again when the access or the role returns.

`POST /auth/password-reset/confirm` takes the code only in the header `Authorization: Bearer <code>`, and JSON with `newPassword`, which follows the same rules as at registration:

```sh
curl -i -X POST http://localhost:3000/auth/password-reset/confirm \
  -H "Authorization: Bearer 7K3M-Q9XR-2FHT-W8PD" \
  -H "Content-Type: application/json" \
  -d '{"newPassword":"a long new passphrase"}'
```

The reset ends all of the employee's sessions and does not sign them in. Every unusable code responds 401 with the same message and the header `WWW-Authenticate: Bearer`, whatever the body is. With a good code, an invalid new password responds 400, names the field in `error.fields` and does not use up the code. The code opens no other endpoint.

After 100 responses with 401 to one IP address in 15 minutes, the endpoint responds 429 with the same headers as sign-in, and IP addresses are counted as at sign-in. The counters are separate from those of sign-in, so an employee who reached the sign-in limit can still reset their password. A reset does not clear the sign-in limit.

The log records every issued code and every reset with the ids of the employee and the administrator, without the code, the password or a contact.

#### Reset on the server

An administrator who has nobody to ask for a code resets their own password on the server:

| Where                    | Command                       |
| ------------------------ | ----------------------------- |
| Source code              | `npm run password:reset`      |
| Compiled build (`dist/`) | `npm run password:reset:prod` |

The command needs an interactive terminal. It asks for a username, email address or phone number, shows whose record it found, and continues only after the answer `yes`. Then it asks for the new password twice, under the same rules as at registration. The password is not displayed and cannot be passed as an argument.

The command works only for an active administrator. It ends all of their sessions and withdraws all of their reset codes, and the rest of the record stays the same. The server can keep running. The sign-in limit is not cleared, so after too many failed sign-ins wait 15 minutes or restart the server.

#### Code by email

An employee with a confirmed email address gets a code without an administrator:

1. They send an email with the subject `RESET` from this address to the service mailbox. Letter case and spaces around the word do not matter, and the text is not read.
2. The API checks the inbox every 30 seconds and sends a code of the same format to the address in the employee's record. It also works once and for 15 minutes.

The code goes only to an active employee, whatever their role. The sender address is easy to forge, so it only helps to find the employee, and `Reply-To` is never used. Nobody else receives an answer. Automatic emails, mailing lists, delivery failures and emails from the shop's own addresses are ignored, and so are emails that arrived more than 15 minutes ago or before the first start with this mailbox.

While an email code is valid, another email neither replaces nor extends it, so a forged request cannot stop a reset. Codes from an administrator or the bot stay as they are. A changed email address withdraws the email code. An employee may ask 1 time per minute and 5 times in any 60 minutes, separately from the other limits. An attempt that the email server refused counts, but an email that is ignored because of a valid code does not. The counters are kept in memory, so a restart clears them.

The API opens the mailbox read-only: emails stay unread and in place. The database keeps the position in the mailbox, so one email never creates two codes. If the email server certainly did not accept the message, the code is withdrawn, and the employee can ask again. If the result is unknown, the code stays valid. The API never sends a code again by itself.

The log records an issued code with the id of the employee, and for a refusal or a failure only its category.

#### Code in Telegram

An employee with a confirmed phone number gets a code without an administrator:

1. They send `/reset` to the bot in a private chat.
2. Within 10 minutes they share their own number with the button of the bot.
3. The bot sends a code of the same format, which also works once and for 15 minutes.

The code goes only to an active employee, whatever their role, and only to the Telegram account with which they confirmed the number. Everyone else receives the same answer, which advises them to ask an administrator, so the bot does not show who works in the shop. A forwarded or someone else's contact, a group chat and a message older than 15 minutes give no code. Without `/reset` a shared number only links the chat for confirmation codes.

A newer code from the bot replaces the earlier one, but not a code from an administrator. A changed phone number and a confirmation of the number with another Telegram account withdraw it too. An employee may ask 1 time per minute and 5 times in any 60 minutes, separately from the limits of confirmation codes. A code that Telegram refused counts, and it is not sent again: the employee sends `/reset` again. The counters and the 10 minutes are kept in memory, so after a restart the employee also sends `/reset` again.

The log records an issued code with the id of the employee, and for a refusal or a failure only its category.

## Contact confirmation

Access depends only on the session and the role, so employees can work without confirming their contacts. A [password reset](#password-reset) with a code from an administrator does not need it either.

| Endpoint                               | Access    | Success               |
| -------------------------------------- | --------- | --------------------- |
| `POST /auth/contacts/:contact/code`    | signed in | 202, code sent        |
| `POST /auth/contacts/:contact/confirm` | signed in | 200, current employee |

`:contact` is `email` or `phone`; any other value responds 404. The email code arrives by email, and the phone code arrives in Telegram.

The first endpoint sends a code to the employee's own contact and waits until the service accepts the message. A confirmed contact responds 409. Without a configured service the response is 503, and when the service refuses the message or is unreachable it is 502. An employee may request 1 code per minute and 5 in any 60 minutes for each contact, then the endpoint responds 429 with the same headers as sign-in. Requests that end with 502 count, and those that end with 409 or 503 do not. The counters are kept in memory, so a restart clears them.

A confirmed phone number responds 409 only while the Telegram account that shared it is the one that confirmed it. An employee with a new Telegram account shares the number from it and confirms the number again. So does an employee who confirmed the number before the API recorded Telegram accounts: until then `/reset` does not work for them. `phoneConfirmed` stays `true` meanwhile, and the earlier account keeps receiving reset codes until the new confirmation succeeds.

A Telegram bot cannot write to a phone number first. Before the first phone code, the employee opens the bot and shares their number with its button. Until then the first endpoint responds 409, and the message contains the address of the bot. This response does not count towards the limits. The number shared in Telegram must be the one in the employee's record, so a changed phone number must be shared again.

The second endpoint takes JSON with `code`, a string of 6 digits. A code works once, for 10 minutes, and only for the contact value it was sent to. A new request replaces it, and 5 failed attempts delete it. Every unusable code responds 400 with the same message.

To set up the email service and the Telegram bot, see [Service setup](docs/service-setup.md).

## Employees

| Endpoint                             | Access                 | Success                            |
| ------------------------------------ | ---------------------- | ---------------------------------- |
| `POST /employees`                    | administrator          | 201, new employee                  |
| `GET /employees`                     | administrator, manager | 200, one page of employees         |
| `PATCH /employees/:id`               | administrator          | 200, employee                      |
| `PATCH /employees/:id/contacts`      | administrator          | 200, employee                      |
| `POST /employees/:id/deactivate`     | administrator          | 200, employee                      |
| `POST /employees/:id/activate`       | administrator          | 200, employee                      |
| `POST /employees/:id/password-reset` | administrator          | 201, [reset code](#password-reset) |

`POST /employees` takes JSON with `firstName`, `lastName`, `username`, `email`, `phone`, `role` (`administrator`, `manager` or `worker`) and `password`, all required. Invalid data responds 400, and a username, email or phone number that is already taken responds 409. Both name the fields in `error.fields`.

`GET /employees` returns `employees`, `page`, `limit` and `total`, the number of all employees. The order is the order of registration, and deactivated employees are included with `active: false`. Choose the page with `?page=2&limit=50`. The default is page 1 with 20 employees, and `limit` is at most 100.

`PATCH /employees/:id` takes JSON with any of `firstName`, `lastName`, `username`, `email`, `phone` and `role`, under the same rules as registration. At least one of them is required, and other fields are ignored. Only the fields that were sent change, and a value equal to the current one changes nothing. Invalid data responds 400. A username, email or phone number of another employee responds 409, and so does a change of the administrator's own role. `error.fields` names every refused field; then nothing changes.

A new username does not end the employee's sessions. The next sign-in needs it or a contact, and the old username is free at once. A changed contact follows the rules of the next endpoint. The data of a deactivated employee, including the role, can be corrected too, and this does not return their access.

A new role takes effect at once, also in the employee's current sessions: the next request can use a gained permission and receives 403 for a lost one. The sessions continue, and the employee's confirmation codes and reset codes keep working. An administrator who loses the role also loses the reset codes that they issued to others.

The shop always keeps at least one active administrator. Administrators can neither change their own role nor deactivate themselves, and every change checks in its transaction that its author is still an active administrator. When two administrators change each other's role or deactivate each other at the same time, only the first change succeeds. Administrators can send their own current role together with other changes.

`PATCH /employees/:id/contacts` takes JSON with `email`, `phone` or both, under the same rules as registration. A changed contact becomes unconfirmed, and the code sent to the old value stops working. A value equal to the current one changes nothing. The employee's sessions keep working, and the next sign-in needs the new contact or the username. A contact that belongs to another employee responds 409 and names the field in `error.fields`; then neither contact changes. The contacts of a deactivated employee can be corrected too.

Deactivation ends all of the employee's sessions at once and prevents new ones. The employee stays in the list. Activation allows sign-in again, but does not restore the earlier sessions. Repeating either action changes nothing. An unknown employee responds 404, and an administrator who deactivates themselves receives 409.

A role that does not allow the action responds 403.

## Products

| Endpoint                     | Access                 | Success                   |
| ---------------------------- | ---------------------- | ------------------------- |
| `POST /products`             | administrator, manager | 201, new product          |
| `GET /products`              | all roles              | 200, one page of products |
| `GET /products/:id`          | all roles              | 200, product              |
| `PATCH /products/:id`        | administrator, manager | 200, product              |
| `POST /products/:id/archive` | administrator, manager | 200, product              |
| `POST /products/:id/restore` | administrator, manager | 200, product              |

A product has `id`, `sku`, `name`, `unit`, `archived` and `stock`. `stock` is the stock level: all receipts minus all issues, calculated from the recorded [movements](#movements). It is never negative. `archived` shows whether the product is [archived](#archiving).

`POST /products` takes JSON with `name`, 1 to 200 characters after trimming, and `unit` (`piece`, `kilogram`, `litre` or `metre`), both required. Invalid data responds 400 and names the fields in `error.fields`. The API assigns the SKU from the id, for example `P-000001`, and ignores `sku` in the request.

Two products cannot have the same name. Names that differ only in letter case, extra spaces or Unicode form count as the same, in Cyrillic as well as in Latin. The name of an archived product stays taken. A taken name responds 409 and names `name` in `error.fields`. The product keeps the name as entered, without spaces at the ends.

`PATCH /products/:id` takes JSON with `name`, `unit` or both, under the same rules as addition. The name can be corrected at any time, and the unit only until the first movement; after that a different unit responds 409 and names `unit` in `error.fields`, even if the stock level is 0. The current unit is always accepted. When one part of the request is refused, nothing changes, and `error.fields` names every refused field. The SKU stays the same.

`GET /products` returns `products`, `page`, `limit` and `total`, in the order in which they were added. It shows only products that are not archived, and `?archived=true` shows only archived ones. `?archived=false` is the default, and any other value responds 400. `total` counts all products that match the filters.

`?search=` finds products whose name or SKU contains the text, for example `?search=000012`. Letter case, extra spaces and Unicode form do not matter. The text is one phrase, so its words must stand together in the same order, and `%` and `_` are ordinary characters. An empty search does not filter, and one longer than 200 characters responds 400. The search works together with `archived` and the pages.

The pages work like those of `GET /employees`. An unknown product responds 404.

A role that does not allow the action responds 403.

### Archiving

Archive a product that the shop no longer trades in. Only a product with a stock level of 0 can be archived; otherwise the response is 409. An archived product keeps its SKU and history, can still be opened and corrected under the same rules, but a new movement of it responds 409. Restoration returns it to the usual list. Repeating either action responds 200 and changes nothing.

## Movements

| Endpoint                      | Access                         | Success                             |
| ----------------------------- | ------------------------------ | ----------------------------------- |
| `POST /products/:id/receipts` | administrator, manager, worker | 201, new movement; 200 for a repeat |
| `POST /products/:id/issues`   | administrator, manager, worker | 201, new movement; 200 for a repeat |
| `GET /products/:id/movements` | all roles                      | 200, one page of movements          |

A receipt brings a quantity of a product into stock, and an issue takes it out for any reason. A mistake is corrected with an opposite movement. A movement has `id`, `type` (`receipt` or `issue`), `quantity`, `comment`, `createdAt` (ISO 8601, UTC) and `employee`, its author, with only `id`, `firstName` and `lastName`. The server sets the time and takes the author from the session; values for them in the request have no effect.

The endpoints that record a movement take JSON with `quantity`, required, and `comment`, optional. `quantity` is a number greater than 0 and at most 1,000,000. It must be whole for a `piece`, and has at most 3 decimal places for the other units; the API never rounds it. Sums are exact. `comment` has at most 500 characters after trimming, and an empty one is returned as `null`. Invalid data responds 400 and names the fields in `error.fields`. An unknown product responds 404.

An issue larger than the stock level responds 409, and `error.fields.quantity` gives the available quantity, for example `Only 3 available`. Nothing is recorded then. An issue of the whole stock level leaves 0.

`GET /products/:id/movements` returns the history of one product: `movements`, `page`, `limit` and `total`, the number of all its movements. The newest movement is first, in the order of recording. The pages work like those of `GET /employees`. Movements of a deactivated employee keep their author. No endpoint changes or deletes a movement.

### Repeated requests

Every request that records a movement needs an `Idempotency-Key` header with a UUID of any version, in any letter case. A missing or malformed key responds 400 and names the header in `error.fields`. Create a new key for each movement, and send the same key again when the response was lost:

- The same key with the same author, product, type, quantity and comment responds 200 with the movement already recorded. Nothing is recorded twice. This also works when the stock level is no longer sufficient for the issue or the product has since been archived.
- The same key with any difference responds 409.

A key has no time limit. A refused request does not use up its key.

## Configuration

All variables are optional, but the SMTP, IMAP and Telegram variables only together, see below. To change them, copy `.env.example` to `.env`.

| Variable                | Default               | Meaning                                                        |
| ----------------------- | --------------------- | -------------------------------------------------------------- |
| `PORT`                  | `3000`                | HTTP port                                                      |
| `DATABASE_PATH`         | `./data/inventory.db` | SQLite database file                                           |
| `LOG_LEVEL`             | `info`                | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent` |
| `COOKIE_SECURE`         | `true`                | Send the session cookie only over HTTPS: `true` or `false`     |
| `TRUST_PROXY`           | `0`                   | Number of reverse proxies in front of the API                  |
| `SMTP_HOST`             | none                  | Email server                                                   |
| `SMTP_PORT`             | none                  | Port of the email server, usually `587` or `465`               |
| `SMTP_FROM`             | none                  | Sender address                                                 |
| `SMTP_USER`             | none                  | User name for the email server                                 |
| `SMTP_PASSWORD`         | none                  | Password for the email server                                  |
| `IMAP_HOST`             | none                  | Server of the service mailbox                                  |
| `IMAP_PORT`             | none                  | Port with TLS from the first byte, usually `993`               |
| `IMAP_USER`             | none                  | User name for the mailbox                                      |
| `IMAP_PASSWORD`         | none                  | Password for the mailbox                                       |
| `TELEGRAM_BOT_TOKEN`    | none                  | Token of the Telegram bot                                      |
| `TELEGRAM_BOT_USERNAME` | none                  | Username of the Telegram bot, without `@`                      |

With `COOKIE_SECURE=true` some clients do not send the cookie over plain HTTP, and requests after sign-in respond 401. For local development over HTTP set `COOKIE_SECURE=false`. Keep `true` in production.

`TRUST_PROXY` must match the real deployment, because the sign-in and password reset limits depend on the client's IP address. With `0` the API uses the address of the connection and ignores the `X-Forwarded-For` header.

- If the value is too low, all employees share the proxy's address, and the failed sign-ins of one person can lock out everyone.
- If the value is too high, a client can forge its address and avoid the limits.

Without the SMTP variables the server starts with a warning, and email codes are not available. `SMTP_HOST`, `SMTP_PORT` and `SMTP_FROM` are required together, and `SMTP_USER` and `SMTP_PASSWORD` are an optional pair. `IMAP_HOST`, `IMAP_PORT`, `IMAP_USER` and `IMAP_PASSWORD` are required together and need the SMTP variables, because SMTP sends the code. Without them the server starts with a warning, and employees cannot ask for a reset code by email, but confirmation codes still work. Without the Telegram variables the server also starts with a warning, and employees can neither confirm a phone number nor ask for a reset code in Telegram. `TELEGRAM_BOT_TOKEN` and `TELEGRAM_BOT_USERNAME` are required together. A partial configuration stops the startup. [Service setup](docs/service-setup.md) explains where to get the values.

## Commands

| Command                       | What it does                                                   |
| ----------------------------- | -------------------------------------------------------------- |
| `npm run dev`                 | Run the server with reload and readable logs                   |
| `npm run build`               | Compile TypeScript to `dist/`                                  |
| `npm start`                   | Run the compiled server                                        |
| `npm test`                    | Run the tests                                                  |
| `npm run typecheck`           | Check types                                                    |
| `npm run lint`                | Check code style                                               |
| `npm run format`              | Fix code style                                                 |
| `npm run db:generate`         | Generate a migration from the schema                           |
| `npm run db:migrate`          | Apply migrations to the database                               |
| `npm run admin:create`        | Create an administrator                                        |
| `npm run admin:create:prod`   | Create an administrator with the compiled build                |
| `npm run password:reset`      | Reset the password of an administrator                         |
| `npm run password:reset:prod` | Reset the password of an administrator with the compiled build |
| `npm run clean:macos`         | Delete the `._*` files that macOS creates                      |

### `._*` files on macOS

On a disk that cannot store macOS file attributes, for example exFAT, macOS puts them into separate `._*` files next to the originals. They cannot be turned off, but they are safe to delete here. In `node_modules` they can prevent a native package such as `argon2` from loading, and in `.git` they cause `git fsck` errors.

`npm install` deletes them from the whole project. At any other time run `npm run clean:macos`. To avoid them completely, keep the project on an APFS disk.

## Structure

```
src/
  app.ts        builds the Express application
  server.ts     starts and stops the server
  features/     one folder per domain
  shared/       code used by all domains: config, database, email, Telegram, HTTP errors and request rules
docs/
  openapi.yaml  description of the API, served at /docs and /openapi.json
drizzle/        generated migrations
```

Each domain keeps its routes, tables and tests in its own folder. Re-export its tables from `src/shared/db/schema.ts` so that `drizzle-kit` can see them.

When you add an operation, describe it in `docs/openapi.yaml`. A test fails when the document and the application do not have the same operations.

Tests use SQLite files in `data/test/`. The folder is cleared before each run, so you can inspect a database after a failure.
