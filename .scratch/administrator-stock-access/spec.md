# Administrator stock access

Status: ready-for-agent

## Problem Statement

An administrator can add, correct, archive and restore products, but cannot record movements. When an administrator receives goods or takes them out of stock, the API responds 403, so they need a manager or a worker to record the receipt or the issue.

## Solution

An administrator records receipts and issues under the same rules as a manager and a worker. The permissions of managers and workers stay the same. Movements still cannot be changed or deleted.

## User Stories

### Recording

1. As an administrator, I want to record a receipt, so that the stock level includes the goods that I accepted.
2. As an administrator, I want to record an issue, so that the stock level does not include the goods that I took out.
3. As an administrator, I want to add a comment to a movement, so that other employees know the reason for it.
4. As an administrator, I want to issue the whole stock level of a product, so that I can then archive it without help.
5. As an administrator, I want to correct my own mistake with an opposite movement, so that the stock level is right and the history stays complete.
6. As an administrator, I want to correct another employee's mistake with an opposite movement, so that the correction does not wait for that employee.
7. As an administrator, I want to record movements without confirmed contacts, so that I can work right after my first sign-in.

### Refusals

8. As an administrator, I want an issue larger than the stock level to be refused with the available quantity, so that I can correct the request and the stock level never becomes negative.
9. As an administrator, I want a 400 response that names each invalid field, so that I can correct the request.
10. As an administrator, I want a 404 response for an unknown product, so that I know that the id is wrong.
11. As an administrator, I want a new movement of an archived product to be refused, so that a product withdrawn from trade does not get new stock.
12. As an administrator, I want a refused request to change nothing, so that I can safely send a corrected one.

### Repeated requests

13. As an administrator, I want to repeat a request with the same `Idempotency-Key` after a lost response, so that the movement is not recorded twice.
14. As an administrator, I want a repeat to return the movement already recorded, so that I know that the first request succeeded.
15. As an administrator, I want a used key with different data to be refused, so that a mistake in the client does not hide a movement.

### History

16. As an employee, I want to see the administrator as the author of their movements, so that I know who recorded them.
17. As an employee, I want a correction by an administrator to show the administrator as its author, so that the original movement keeps its own author.
18. As an administrator, I want nobody to change or delete movements, including me, so that the history stays evidence of who recorded what.

### Roles and access

19. As a manager, I want my permissions to stay the same, so that my work does not change.
20. As a worker, I want my permissions to stay the same, so that my work does not change.
21. As an employee who becomes an administrator during a request, I want my movement to be recorded, so that the role change does not interrupt my work.
22. As a shop owner, I want a request from an ended session to be refused, also when it comes from an administrator, so that a person without access cannot record movements.

## Implementation Decisions

### API contract

- `POST /products/:id/receipts` and `POST /products/:id/issues` respond 201 to an administrator and return the new movement.
- `GET /products/:id/movements` shows the administrator as the author, in `employee` with `id`, `firstName` and `lastName`.
- A repeat by the same administrator with the same `Idempotency-Key` and the same data responds 200 with the movement already recorded. The history and the stock level do not change.
- An issue larger than the stock level responds 409. Nothing is recorded, and the stock level does not change.
- The format of requests and responses does not change.

### Permissions

- Only the stock router changes: both routes that record a movement list the three roles explicitly: administrator, manager and worker. A role added in the future does not get this permission by itself.
- The second check of the session and the role, in the same transaction as the write, stays. A session that ended still responds 401 and records nothing.
- With the current three roles, a role change can no longer cause a 403 response when a movement is recorded.

### Unchanged rules

- The rules for the quantity, the comment, archived products, the stock level and `Idempotency-Key` do not depend on the role.
- The database schema does not change, so no migration is needed.

### Documents

- The README is updated together with the code: the introduction and the access column of the movements table.

## Testing Decisions

- A good test checks only external behavior: it sends a request and checks the response, the history and the stock level. It does not depend on how the check of roles is written.
- There is one seam, the HTTP API of the application with a test database. It already exists, and no new test tools are needed.
- Prior art: the tests of movements, of the movement history, of access by role, and of access changes during a request.
- New tests cover an administrator's receipt, issue, authorship in the history, repeated request and refused issue.
- Tests that expect 403 for an administrator who records a movement now expect success, because the required behavior changed.
- In the tests of access changes during a request, the 403 cases for movements are removed, because no current role is refused. New cases check that a change of the author's role to administrator does not prevent the recording, both while the body arrives and just before the write.
- The test that refuses a used key after a role change to administrator now expects the usual result for that key: 200 for the same movement and 409 for a different one. Its 401 part stays.
- The 401 cases for movements, and the 401 and 403 cases for products and employees, stay.

## Out of Scope

- Changing or deleting movements.
- Changes to the permissions of managers and workers.
- The author's role in the movement history.
- Changes to how administrators manage employees and products.

## Further Notes

- The glossary already describes the new rule: an administrator records movements.
- The feature follows ADR 0002: movements stay immutable, and a mistake is corrected by an opposite movement. It does not need an ADR of its own.
- The feature depends on the code of `employee-administration`, so that branch must be merged first.
