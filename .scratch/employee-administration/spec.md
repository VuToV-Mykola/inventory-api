# Employee administration

Status: ready-for-agent

## Problem Statement

An administrator can register an employee, correct their contacts and control their access, but cannot correct a misspelled name, replace a username or change a role. When a worker becomes a manager, the shop has no way to record it.

A new employee also cannot start working after registration. The API refuses almost every request until they confirm both their email address and their phone number. The shop needs contact confirmation only to protect the reset of a forgotten password, so this limit stops people from working without a good reason.

## Solution

Access to the API depends only on a valid session and the employee's role. Contact confirmation stays available to every employee, and is needed only to reset a forgotten password on their own.

An administrator corrects an employee's first name, last name, username, contacts and role with one request, which is saved completely or not at all. A role change takes effect in the employee's current sessions. Only administrators manage employees, and managers can only see the list. No role change or deactivation can leave the shop without an active administrator.

## User Stories

### Access without contact confirmation

1. As a worker, I want to use the API right after my first sign-in, so that I can start working without confirming my contacts.
2. As a manager, I want to see the employees and products without confirmed contacts, so that a missing email or Telegram code does not stop my work.
3. As an administrator, I want full use of my role without confirmed contacts, so that I can manage the shop from the first day.
4. As an employee, I want to change my password with my current password without confirmed contacts, so that I can protect my access at any time.
5. As an employee, I want to keep my access when an administrator changes my contact, so that a correction does not interrupt my work.
6. As an employee, I want to confirm my own email address and phone number, so that I can prove that they belong to me.
7. As an employee with a confirmed email address, I want to reset a forgotten password on my own, so that I can sign in again without help.
8. As an employee, I want a reset link to go only to a confirmed email address, so that a misspelled address does not give a stranger my access.
9. As a person who runs the server, I want employees to work without SMTP and Telegram, so that these services are optional for daily work.

### Correction of employee data

10. As an administrator, I want to correct an employee's first name and last name, so that the list and the movement history show the right person.
11. As an administrator, I want to replace an employee's username, so that I can correct a mistake made at registration.
12. As an administrator, I want to correct names, username, contacts and role in one request, so that a form is saved completely or not at all.
13. As an administrator, I want to send only the fields that change, so that the other data stays as it is.
14. As an administrator, I want values to follow the same rules as at registration, so that the record stays consistent.
15. As an administrator, I want an equal value to change nothing, so that saving an unchanged form has no side effects.
16. As an administrator, I want a 400 response that names each invalid field, so that I can correct the request.
17. As an administrator, I want a 409 response that names every refused field, so that I can correct all conflicts at once.
18. As an administrator, I want nothing to change when one field is refused, so that I never have to find out which part was saved.
19. As an administrator, I want a 404 response for an unknown employee, so that I know that the id is wrong.
20. As an administrator, I want to correct the data of a deactivated employee, so that the record is right before their activation.
21. As an administrator, I want a correction to leave a deactivated employee without access, so that only activation returns it.
22. As an administrator, I want to correct my own names, username and contacts, so that I do not need another administrator for it.
23. As an employee, I want my sessions to continue after my username changes, so that I am not signed out during work.
24. As an employee, I want to sign in with my new username, so that the correction has effect.
25. As an administrator, I want an old username to be free at once, so that another employee can have it.
26. As an employee, I want a changed contact to become unconfirmed, so that nobody resets my password through an address that is not proved to be mine.
27. As an API client, I want the existing contact correction endpoint to keep its contract, so that my integration continues to work.

### Role change

28. As an administrator, I want to change an employee's role, so that their permissions match their work.
29. As an employee with a new role, I want it to take effect in my current session, so that I do not have to sign in again.
30. As an administrator, I want a withdrawn permission to stop working in current sessions, so that the employee cannot use it any longer.
31. As an administrator, I want a request that is in progress during a role change to be refused, so that nothing is recorded with a permission that no longer exists.
32. As an administrator, I want to be refused when I change my own role, so that I do not lose control of the shop by mistake.
33. As an administrator, I want to send my own current role without a refusal, so that I can save a complete form of my own record.
34. As a shop owner, I want at least one active administrator at all times, so that somebody can always manage employees.
35. As a shop owner, I want two administrators who act on each other at the same time to leave one active administrator, so that a coincidence does not remove both.

### Permissions

36. As an administrator, I want to be the only role that registers, corrects, activates and deactivates employees, so that access stays under control.
37. As a manager, I want to see the list of employees, so that I know who works in the shop.
38. As a manager, I want a 403 response when I try to change an employee, so that the limit of my role is clear.
39. As a worker, I want a 403 response for the employee list and employee changes, so that the limit of my role is clear.
40. As a manager, I want to keep my permissions for the list of products, so that this feature does not change my work.
41. As an employee whose session ended during a request, I want a 401 response, so that I know that I must sign in again.

## Implementation Decisions

### Order of work

- The first ticket removes the general contact check. It does not add any new way to recover a password.
- The endpoint for employee correction and the check before writing follow in later tickets.

### Removal of the general contact check

- The check that refuses requests from employees with unconfirmed contacts is removed for all roles. Every address below the session check needs only a valid session and, where the endpoint says so, a role.
- An unknown address responds 404 to every signed-in employee.
- The exemption of the first administrator has no meaning any longer. A new migration removes its column from the employees table, and the code no longer sets it. This is the only schema change of the feature.
- Password reset does not change. The link is sent only to an active employee with a confirmed email address, and this applies to every role.
- The contact confirmation endpoints do not change.
- The README and the service setup guide describe the new rule. The steps that expect 403 before confirmation are removed.

### `PATCH /employees/:id`

- Only an administrator may use it. A manager or worker receives 403 with the existing role message.
- It takes JSON with any of `firstName`, `lastName`, `username`, `email`, `phone` and `role`, under the rules and normalization of registration.
- At least one of these fields is required. Without any, the response is 400 and names all six fields in `error.fields`. Other fields, such as `password` and `active`, are ignored, as in the rest of the API.
- Success responds 200 with the employee in the existing response format.
- Invalid data responds 400 and names the fields in `error.fields`. An unknown or malformed id responds 404 with `Employee not found`.
- A value that is equal to the current one after normalization is not a change. It keeps the confirmation of a contact and is never refused.
- A refusal responds 409 with the message `Employee cannot be changed`. `error.fields` names every refused field: `Already taken` for a username, email or phone number of another employee, and `You cannot change your own role` for `role`. Nothing changes then.
- A changed contact follows the rules of the existing contact correction: it becomes unconfirmed, its confirmation code is deleted, and a changed email also deletes the password reset link.
- A role or username change does not end sessions and does not delete confirmation codes or reset links.
- The previous username is not reserved.
- A deactivated employee can be corrected, including their role. This does not return access.
- For simultaneous corrections the last write wins. Only the fields that were sent are written, so corrections of different fields do not undo each other.

### Existing employee endpoints

- `PATCH /employees/:id/contacts` keeps its address, fields, responses and the message `Contact already taken`. Both endpoints use the same logic for a contact change.
- Registration, the employee list, activation and deactivation keep their addresses, roles and responses. An administrator still cannot deactivate themselves.

### Check before writing

- Every write that depends on a role checks again that the session is valid and that the employee's current role allows the action. This covers registration, both corrections, activation and deactivation, all product changes and the recording of movements.
- The check runs in the same transaction as the write, which locks writing from the start. It replaces the present check that covers only deactivation. All these writes share one check.
- A session that ended for any reason, such as sign-out, deactivation, a password reset or expiry, responds 401. A role that no longer allows the action responds 403 with the existing role message. Nothing changes in either case.
- These responses come before 400, 404 and 409, also when the change happened while the request body was arriving. For the existing employee endpoints this changes only the response to a request that was in progress.
- The sets of roles for each action do not change.

### At least one active administrator

- Active means not deactivated. Contact confirmation has no influence on it.
- The guarantee follows from two rules together: administrators cannot change their own role or deactivate themselves, and every write checks in its transaction that its author is still an active administrator. The author of a change therefore always remains one.

## Testing Decisions

- A good test sends HTTP requests and checks the status, the body and the result that a later request shows. It does not check internal functions or the structure of the code.
- There is one seam, and it already exists: the HTTP API of the application with a real SQLite database. No new seams are needed.
- The first ticket has a test of the whole path: an administrator registers an employee (201), the employee signs in (200), and `GET /products` without any confirmed contact responds 200. The test also checks that both contacts are unconfirmed.
- The present tests of the access limit are replaced with tests of the new rule, because the requested behaviour changes. They cover every role, a password change without confirmed contacts, and access that continues after a contact change. Tests of password reset must still pass without changes to their expectations.
- The tests of `PATCH /employees/:id` cover:
  - each field alone and all fields together;
  - invalid values, an empty body and ignored fields;
  - equal values after normalization;
  - one and several taken fields, and a taken field together with the administrator's own role;
  - an unknown employee and a deactivated employee;
  - 403 for a manager and a worker;
  - sessions and sign-in after a username change, and reuse of the old username.
- The tests of a role change use one session before and after it, for both a gained and a lost permission.
- The tests of requests in progress cover an ended session (401) and a changed role (403) for employee, product and movement writes. They include a request that would otherwise respond 400, 404 or 409.
- The tests of the last administrator cover the administrator's own role, and two administrators who change the role of or deactivate each other at the same time.
- The present tests of contact correction, activation, deactivation and the permissions for products stay and must pass.
- Prior art: the employee tests already reproduce a change during a request by replacing one call of the database transaction or of the password hashing. The stock tests cover slow request bodies and separate processes. The product correction tests cover a 409 response with several fields.

## Out of Scope

- New ways to recover a password: a reset by an administrator, and a reset through a confirmed phone number.
- A change of another employee's password by an administrator.
- Deletion of employees.
- `GET /employees/:id`.
- A record of who changed an employee and when.
- Detection of conflicting simultaneous corrections.
- Changes to the permissions for products and movements.

## Further Notes

- Until a later feature adds other ways to recover a password, an employee with only a confirmed phone number cannot reset a forgotten password on their own.
- When no administrator can sign in, the existing command that creates an administrator on the server remains the way to recover.
- The migration deletes the exemption values permanently. Apply it with the usual migration command after the update.
- The decision to keep sessions in the database makes a role change effective at once, because every request reads the employee again. No ADR changes.
- The glossary already contains the terms Role change and Username and the new meaning of Contact confirmation.
