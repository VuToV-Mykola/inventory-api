# 03: Registration and employee list

**What to build:** An administrator registers an employee with any role, and the employee can sign in. Administrators and managers see the list of all employees.

**Blocked by:** 01 (Sign-in and protection by default)

**Status:** ready-for-agent

**Spec:** `.scratch/employee-auth/spec.md`

## Acceptance criteria

- [ ] An administrator registers an employee with all required fields and any of the three roles. The response has no password hash.
- [ ] Invalid data responds 400 with a message for each invalid field.
- [ ] A taken username, email or phone number responds 409 and names the field, including when two registrations arrive at the same time.
- [ ] Usernames, emails, phone numbers and passwords follow the rules in the spec. The command and registration share the same validation.
- [ ] The list contains all employees, in pages chosen with `page` and `limit`, and shows the role, whether each contact is confirmed, and whether the employee is active.
- [ ] Managers can read the list but not register. Workers can do neither. A missing role responds 403.
- [ ] New employees have unconfirmed contacts and are not exempt. Their access is not limited yet; ticket 08 adds the limit.
- [ ] Lint, type check, tests and build pass.

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`.

1. As the administrator, register a manager and a worker: 201. Repeat one registration: 409 with the field name.
2. Register with a short password: 400 with the field name.
3. Sign in as the manager and request the list: 200. Try to register: 403.
4. Sign in as the worker and request the list: 403.
