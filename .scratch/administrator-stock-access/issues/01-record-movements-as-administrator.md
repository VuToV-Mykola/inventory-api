# 01: Record movements as an administrator

**What to build:** An administrator records receipts and issues of a product under the same rules as a manager and a worker, and the movement history shows the administrator as the author. The permissions of managers and workers stay the same. Movements still cannot be changed or deleted.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] An administrator who records a receipt or an issue gets 201 with the new movement, and the stock level changes by its quantity.
- [ ] The movement history shows the administrator as the author, with only `id`, `firstName` and `lastName`.
- [ ] A repeat by the same administrator with the same `Idempotency-Key` and the same data responds 200 with the movement already recorded. The history and the stock level do not change.
- [ ] An administrator's issue larger than the stock level responds 409 with the available quantity. Nothing is recorded, and the stock level does not change.
- [ ] The permission to record movements lists the three roles explicitly: administrator, manager and worker.
- [ ] A change of the author's role to administrator during the request does not prevent the recording, both while the body arrives and just before the write.
- [ ] After such a change just before the write, a used key responds 200 for the same movement and 409 for a different one.
- [ ] A request to record a movement from a session that ended still responds 401 and records nothing.
- [ ] Managers and workers can do exactly what they could do before. The 401 and 403 responses for products and employees do not change.
- [ ] The tests check this behavior through the HTTP API. Tests that expected 403 for a movement recorded by an administrator are updated, and the 403 cases that no current role can reach are removed.
- [ ] The README says that administrators record movements, in the introduction and in the table of movement endpoints.
- [ ] The API format and the database schema do not change.
