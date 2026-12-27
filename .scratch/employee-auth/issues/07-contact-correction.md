# 07: Contact correction

**What to build:** An administrator corrects an employee's email or phone number, for example after a typing mistake at registration. The corrected contact must be confirmed again.

**Blocked by:** 06 (Email confirmation)

**Status:** ready-for-agent

**Spec:** `.scratch/employee-auth/spec.md`

## Acceptance criteria

- [ ] An administrator can change the email, the phone number, or both. The same validation applies as at registration.
- [ ] A changed contact becomes unconfirmed. The other contact keeps its state.
- [ ] A changed email deletes the code sent to the old address. That code does not confirm the new address.
- [ ] A value equal to the current one, after normalization, changes nothing and keeps the confirmation.
- [ ] A contact that belongs to another employee responds 409 and names the field. An unknown employee responds 404.
- [ ] The employee's sessions keep working. The employee can sign in with the new contact and not with the old one.
- [ ] When the administrator is deactivated while the request is in progress, the response is 401 and nothing changes. The check is in the same transaction as the change.
- [ ] Managers and workers receive 403.
- [ ] Lint, type check, tests and build pass.

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`.

1. As the administrator, change a worker's email: 200, and the email is unconfirmed.
2. Sign in as the worker with the new email: 200. With the old one: 401.
3. Change the phone number to one that is taken: 409.
4. As the worker, try to change a contact: 403.
