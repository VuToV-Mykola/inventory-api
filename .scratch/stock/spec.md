# Stock

Status: done

Terms in this spec follow `GLOSSARY.md`. All project documentation for this feature is written in English.

## Problem Statement

The shop can manage its employees in the API, but not its stock. Nobody can see in the API which products the shop has, how much of each is in stock, or why that quantity changed. When a quantity looks wrong, there is no record of who took a product out or brought it in.

## Solution

Administrators and managers keep a list of products, each with a name, an SKU and a unit of measure. Managers and workers record movements: a receipt when a product arrives and an issue when it leaves. Every signed-in employee sees the current stock level of every product and the full history of each product, with the author of every movement.

The API never lets a stock level become negative: an issue larger than the stock level is refused. Movements cannot be changed or deleted, so the history always explains the stock level.

## User Stories

### Products

1. As a manager, I want to add a product with a name and a unit of measure, so that the shop can track its stock.
2. As an administrator, I want to add products too, so that the list can be prepared before other employees start work.
3. As a manager, I want the system to assign the SKU, so that I do not have to invent codes or check that they are free.
4. As a worker, I want an SKU that is short and easy to read, so that I can say it aloud or write it on a label.
5. As a manager, I want a second product with the same name to be refused, so that the stock of one product is not split between two records.
6. As a manager, I want names that differ only in letter case or extra spaces to count as the same, in Cyrillic as well as in Latin, so that a typing difference does not create a duplicate.
7. As a manager, I want the name of an archived product to stay taken, so that I restore the old product instead of creating a copy.
8. As a manager, I want to choose the unit of measure from a fixed list, so that one unit is not written in several ways.
9. As a manager, I want to correct the name of a product at any time, so that a typing mistake does not stay forever.
10. As a manager, I want to correct the unit of measure before the first movement, so that a mistake made when adding the product is easy to fix.
11. As a manager, I want a change of the unit to be refused after the first movement, so that recorded quantities keep their meaning.
12. As a manager, I want an invalid request to name every invalid field, so that I can correct them all at once.
13. As an administrator, I want workers to be unable to change the list of products, so that it stays in order.

### Archiving and restoration

14. As a manager, I want to archive a product that the shop no longer trades in, so that the list shows only current products.
15. As a manager, I want archiving to be refused while the product is in stock, so that goods on the shelf do not disappear from the list.
16. As a manager, I want an archived product to keep its movements, so that the history is not lost.
17. As a manager, I want to see the archived products separately, so that I can find one to restore.
18. As a manager, I want to restore a product with the same SKU and history, so that a seasonal product can return.
19. As a manager, I want repeated archiving or restoration to change nothing, so that a repeated request is harmless.

### Movements

20. As a worker, I want to record a receipt of a product, so that the stock level grows when goods arrive.
21. As a worker, I want to record an issue of a product for any reason, so that the stock level falls when goods leave.
22. As a manager, I want to record receipts and issues too, so that work continues when no worker is present.
23. As a worker, I want to record a fractional quantity for kilograms, litres and metres, so that I can issue 1.5 kg.
24. As a manager, I want a fractional quantity of pieces to be refused, so that nobody issues half a piece.
25. As a worker, I want fractional quantities to add up exactly, so that the stock level has no rounding errors.
26. As a worker, I want an issue larger than the stock level to be refused with the available quantity, so that I know how much I can take.
27. As a worker, I want to issue exactly the whole stock level, so that the product can reach zero.
28. As a manager, I want only one of two simultaneous issues to succeed when there is not enough for both, so that the stock level never becomes negative.
29. As a worker, I want to add an optional comment to a movement, so that others understand the reason.
30. As a worker, I want to correct a mistake with an opposite movement, so that the stock level becomes right again.
31. As a manager, I want movements to be impossible to change or delete, so that I can trust the history.
32. As a worker, I want to repeat a request safely after a lost connection, so that one delivery is not recorded twice.
33. As a worker, I want a repeated request to return the movement already recorded, so that I know it succeeded.
34. As a developer of a client application, I want the reuse of a key with different data to be refused, so that a client error does not go unnoticed.
35. As a manager, I want movements of an archived product to be refused, so that an archived product always has a stock level of zero.
36. As an administrator, I want the author of a movement to come from the session, so that nobody can record a movement in another person's name.
37. As a manager, I want to enter the opening stock as ordinary receipts, so that no separate procedure is needed.

### Stock levels and history

38. As a worker, I want to see all products with their current stock levels in one list, so that I know what is available.
39. As a worker, I want products without movements to have a stock level of zero, so that they are not missing from the list.
40. As a worker, I want to find a product by part of its name or SKU, in any letter case, so that I do not have to look through all pages.
41. As an employee, I want the list in pages with the total number, so that it stays fast and I know its size.
42. As an employee, I want to open one product with its stock level, so that I do not have to search the list for it.
43. As an employee, I want to see the movements of a product with the newest first, so that I see recent changes at once.
44. As a manager, I want to see the type, quantity, time, author and comment of every movement, so that I can find out what happened.
45. As a manager, I want movements of a deactivated employee to keep their author, so that the history stays complete after someone leaves.
46. As an employee, I want colleagues to see only my name in the history, so that my contacts stay private.

### Protection

47. As an administrator, I want products and movements to be available only to signed-in employees with confirmed contacts, so that the existing access rules apply to the stock too.
48. As an administrator, I want an employee deactivated during a request to be unable to complete it, so that the withdrawal of access takes effect at once.

## Implementation Decisions

### Modules

- A new stock domain holds products and movements together: their tables, input rules, operations, routes and tests. They share one domain because the stock level, archiving and the change of a unit all depend on movements.
- Its router is added below the check for confirmed contacts, so the existing session and contact rules apply without changes. Roles use the existing role check.
- The page and limit rules and the parsing of an id now belong to the employees router. They move to shared HTTP code, and both domains use them. The behavior of the employee endpoints does not change.
- The check that the acting employee is still active is shared with the employees domain in the same way.
- No new dependencies and no new configuration variables.

### API contract

| Endpoint                      | Access                 | Success                             |
| ----------------------------- | ---------------------- | ----------------------------------- |
| `POST /products`              | administrator, manager | 201, new product                    |
| `GET /products`               | all roles              | 200, one page of products           |
| `GET /products/:id`           | all roles              | 200, product                        |
| `PATCH /products/:id`         | administrator, manager | 200, product                        |
| `POST /products/:id/archive`  | administrator, manager | 200, product                        |
| `POST /products/:id/restore`  | administrator, manager | 200, product                        |
| `POST /products/:id/receipts` | manager, worker        | 201, new movement; 200 for a repeat |
| `POST /products/:id/issues`   | manager, worker        | 201, new movement; 200 for a repeat |
| `GET /products/:id/movements` | all roles              | 200, one page of movements          |

- A product has `id`, `sku`, `name`, `unit`, `archived` and `stock`. `stock` is a number and is present in every product response.
- A movement has `id`, `type` (`receipt` or `issue`), `quantity`, `comment` (`null` when there is none), `createdAt` (ISO 8601, UTC) and `employee` with only `id`, `firstName` and `lastName`.
- Errors keep the existing format: a message, and `fields` when specific fields are at fault. Messages are in English, like the existing ones.
- An unknown or malformed product id responds 404. A role that does not allow the action responds 403.
- An acting employee who was deactivated during the request receives 401, before any other result of the operation. This includes a deactivation while the body of the request is still arriving: 401 comes before invalid fields and an unknown product.
- A body that is an array counts as an object without fields, so the response names the required fields.

### Products

- `POST /products` takes `name` and `unit`, both required. `PATCH /products/:id` takes `name`, `unit` or both; a request with neither responds 400 and names both.
- A name has 1 to 200 characters after trimming.
- Names are compared in a normalized form: trimmed, with each run of whitespace replaced by one space, in lower case, and then in Unicode NFC. NFC comes last, because some letters have a single character only in lower case, for example `ǰ`. The product keeps the name as entered, only trimmed.
- The normalized name is stored in its own column with a unique index. SQLite ignores letter case only for Latin letters, so the normalization happens in the application. The database, not a check in advance, decides between two simultaneous additions. A correction checks the name under the write lock, so that one refusal can name both `name` and `unit`; the unique index stays behind it.
- A taken name responds 409 and names `name`. Archived products count.
- Units are `piece`, `kilogram`, `litre` and `metre`. A `piece` quantity is whole; the others allow up to 3 decimal places. The list is in the code.
- A changed unit responds 409 and names `unit` when the product has any movement. Sending the current unit is not a change. When one part of a `PATCH` is refused, nothing changes.
- An archived product can be corrected under the same rules.
- The SKU is `P-` and the product id padded with zeros to 6 digits, for example `P-000001`. Longer ids are not cut. It is calculated and not stored. `sku` in a request has no effect.

### Archiving and restoration

- Archiving needs a stock level of zero, otherwise it responds 409. The check and the change happen in one transaction.
- The product stores the time of archiving; no time means that it is not archived.
- Repeating archiving or restoration responds 200 and changes nothing, including the time of archiving.

### Movements

- Movements are immutable and stock levels are calculated from them, see ADR 0002. There is no endpoint that changes or deletes a movement.
- The request takes `quantity`, required, and `comment`, optional, of at most 500 characters after trimming. An empty comment is the same as none.
- `quantity` is a JSON number greater than 0 and at most 1,000,000. Too many decimal places for the unit responds 400 and names `quantity`; the value is never rounded silently.
- Quantities are stored as whole thousandths, so sums are exact. The check for decimal places must accept every valid value: a plain multiplication by 1000 gives inexact results for some of them, such as 1.005.
- The server sets the time and the author. Values for them in the request have no effect.
- A movement is recorded in one transaction that locks writing from the start. It checks in this order: the acting employee is active; the idempotency key; the product exists; the quantity fits its unit; the product is not archived; for an issue, the stock level is sufficient.
- An issue larger than the stock level responds 409, names `quantity` and gives the available quantity. Nothing is recorded.
- A movement of an archived product responds 409.

### Repeated requests

- Both movement endpoints require the `Idempotency-Key` header with a UUID. A missing or malformed key responds 400 and names the header. Any version of UUID is accepted, and letter case does not matter.
- The key is stored with the movement, unique among all movements, without a time limit.
- A repeat with the same author, product, type, quantity and comment responds 200 with the movement already recorded, even if the product has since been archived or the stock level is no longer sufficient.
- The same key with any difference responds 409.
- A refused request does not use up its key.

### Lists

- Both lists use the existing page rules: `page` from 1, `limit` from 1 to 100, 20 by default. The responses have `products` or `movements`, with `page`, `limit` and `total`. `total` counts everything that matches the filters.
- Products are in the order in which they were added. Movements are newest first, in the order of recording.
- `GET /products` shows only products that are not archived. `?archived=true` shows only archived ones, `?archived=false` is the default, and any other value responds 400.
- `?search=` finds products whose normalized name or SKU contains the normalized text as one phrase. `%` and `_` are ordinary characters. An empty search does not filter. A search longer than 200 characters responds 400.
- Both filters and the pages work together.
- `GET /products/:id` and the movements work for archived products too.

### Data model

- Products: id, name, normalized name (unique), unit, time of archiving (optional).
- Movements: id, product, type, quantity in thousandths, comment (optional), author, time, idempotency key (unique). An index covers the product.
- The change is one or more generated migrations that only add tables and columns. Existing data does not change.

### Documentation

- The README describes the endpoints and rules in the style of the existing sections, and no longer says that there are no stock features.
- The glossary and ADR 0002 already contain the terms and the main decision.

## Testing Decisions

- A good test checks what a client can observe: status, body and the result of later requests. It does not call internal functions or depend on the structure of the code.
- There is one seam, and it already exists: HTTP requests to the application, with a real SQLite file for each test. No new seams and no unit tests of internal functions.
- Prior art: the employee tests. They show registration and sign-in helpers for each role, table-driven checks of invalid fields, simultaneous requests, and access withdrawn between the session check and the transaction by replacing the transaction once.
- Tests look into the database only for facts that the API does not show, such as the time of archiving after a repeat.

Coverage:

- **Access**: every endpoint for every role, and an employee deactivated during each kind of change.
- **Products**: SKU format, every invalid field, duplicate names in Cyrillic with different case and spaces, a name taken by an archived product, two simultaneous additions, and unit changes before and after the first movement.
- **Archiving**: refusal with stock, a repeat, restoration with the same SKU and history, and refused movements.
- **Movements**: limits of quantity and comment, decimal places for each unit, exact sums such as 0.1 + 0.2, values such as 1.005, an issue of the whole stock level, an issue that is too large, two simultaneous issues in one server and in two servers with the same database file, and an author or time in the request without effect.
- **Repeated requests**: a missing or malformed key, a repeat with the same data, a difference in each part of the data, a repeat after archiving, two simultaneous requests with one key, and a key reused after a refusal.
- **Lists**: stock levels, products without movements, order, pages, `total` with filters, search by name and SKU in any case, `%` and `_` in the search, archived products, and no contacts of the author in the history.
- The existing employee tests pass without changes after the page rules move to shared code.

## Out of Scope

- Prices, stock value and suppliers.
- Several warehouses or places within one.
- Stocktaking as a separate operation.
- Documents that contain several products.
- Dates of movements entered by employees.
- Changing, deleting or cancelling movements, and a link from a correction to the mistake it corrects.
- Deletion of products.
- SKUs or barcodes entered by employees.
- Units added over the API, and conversion between units.
- A record of who added, changed, archived or restored a product.
- Filters of the history, sorting options, and search that ignores the order of words.
- Alerts about a low stock level, reports and exports.

## Further Notes

- An administrator cannot record movements. A shop that has only its first administrator must register a manager or a worker first. That employee must confirm both contacts, so SMTP and Telegram must be configured.
- The SKU depends on the product id. SKUs chosen by the shop would later need a stored column and a migration that fills it.
- Every worker sees the names of colleagues in the history, although the list of employees stays closed to them. This is intended.
