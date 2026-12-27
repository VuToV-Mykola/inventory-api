# 03: Correct an employee's names, username and contacts

**What to build:** An administrator corrects an employee's first name, last name, username, email address and phone number with one `PATCH /employees/:id` request. The correction is saved completely or not at all. The role follows in ticket 04.

**Blocked by:** 02 (Check the session and role before every write).

**Status:** ready-for-agent

- [ ] The endpoint takes any of `firstName`, `lastName`, `username`, `email` and `phone`, and responds 200 with the employee in the existing format.
- [ ] The values follow the rules and normalization of registration. Invalid values respond 400 and name the fields in `error.fields`.
- [ ] A body without any of these fields, including an array, responds 400 and names all of them. Other fields, such as `password` and `active`, are ignored.
- [ ] Only the fields that were sent change. A value equal to the current one after normalization changes nothing and keeps the confirmation of a contact.
- [ ] A username, email or phone number of another employee responds 409 with `Employee cannot be changed`. `error.fields` names every taken field with `Already taken`, and nothing changes.
- [ ] An unknown or malformed id responds 404 with `Employee not found`.
- [ ] A manager and a worker receive 403.
- [ ] A changed contact becomes unconfirmed and its confirmation code stops working. A changed email also makes the password reset link stop working.
- [ ] After a username change the employee's sessions continue, sign-in works with the new username and not with the old one, and another employee can receive the old one.
- [ ] A username change does not affect confirmation codes or password reset links.
- [ ] A deactivated employee can be corrected and stays deactivated.
- [ ] Administrators can correct their own names, username and contacts, and keep their access.
- [ ] `PATCH /employees/:id/contacts` keeps its fields, responses and the message `Contact already taken`. Both endpoints use the same logic for a contact change.
- [ ] The check of the session and role from ticket 02 applies to the new endpoint.
- [ ] The README describes the endpoint.
