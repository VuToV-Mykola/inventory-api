# 04: Change an employee's role

**What to build:** An administrator changes an employee's role with `PATCH /employees/:id`, alone or together with other data. The new role takes effect in the employee's current sessions. The shop always keeps at least one active administrator.

**Blocked by:** 02 (Check the session and role before every write), 03 (Correct an employee's names, username and contacts).

**Status:** done

- [x] The endpoint also takes `role` (`administrator`, `manager` or `worker`), alone or with the other fields, and responds 200. Another value responds 400 and names `role`.
- [x] A body without any known field now names `role` as well.
- [x] In the same session, the employee's next request can use a gained permission and receives 403 for a lost one.
- [x] A role change does not end sessions and does not affect confirmation codes or password reset links.
- [x] Administrators who change their own role receive 409 with `Employee cannot be changed`, and `error.fields.role` is `You cannot change your own role`. Nothing changes.
- [x] Administrators can send their own current role together with other changes without a refusal.
- [x] When the administrator's own role and unique fields are refused together, one 409 response names all of them.
- [x] The role of a deactivated employee can be changed. The employee stays deactivated.
- [x] Two administrators who change each other's role at the same time leave one of them an active administrator. The same applies when one changes the role while the other deactivates.
- [x] An administrator whose role changes during their own request to register or correct an employee receives 403, and nothing changes.
- [x] A manager and a worker receive 403 for a role change, also of their own.
- [x] The permissions of each role for products and movements stay the same.
- [x] The README describes the role change and the protection of the last active administrator.
