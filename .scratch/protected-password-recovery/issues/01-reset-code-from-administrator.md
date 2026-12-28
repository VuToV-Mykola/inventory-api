# 01: Reset a password with a code from an administrator

**What to build:** An administrator who has checked an employee's identity issues a reset code with `POST /employees/:id/password-reset`. The employee sends it with a new password to `POST /auth/password-reset/confirm` and signs in again. The public endpoint that started a reset and the links are gone. Tickets 02 to 04 build on these codes.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

Reset codes:

- [ ] A code has 16 random characters of Crockford Base32 in four groups, from a cryptographically secure generator. Letter case and hyphens do not matter when it is used.
- [ ] The database keeps only the SHA-256 hash of the normalized code, with the employee, the way it was issued, the expiry time and the administrator who issued it. The record can also hold codes issued by email and by phone, at most one for each way.
- [ ] A code works once, for 15 minutes from the moment it was issued.

Issuing:

- [ ] An administrator receives 201 with `code` and `expiresAt`, and the header `Cache-Control: no-store`. No body is needed.
- [ ] A manager and a worker receive 403 with the existing role message.
- [ ] An unknown or malformed id responds 404 with `Employee not found`. The administrator's own record and a deactivated employee respond 409.
- [ ] The employee may have any role, another administrator included, and needs no confirmed contact.
- [ ] A new code from an administrator replaces the earlier one.
- [ ] The existing check of the session and the role during a request applies to this write.

Confirmation:

- [ ] The code is accepted only in `Authorization: Bearer <code>`. A code in the URL, the former `token` field or a session cookie gives no access, and the code opens no other endpoint.
- [ ] A missing, malformed, expired, used or withdrawn code responds 401 with `Invalid or expired code` and `WWW-Authenticate: Bearer`, also when the JSON is malformed.
- [ ] With a good code, an invalid `newPassword` responds 400 and names the field. The same code then still works.
- [ ] Success responds 204. The new password, the withdrawal of all codes and the end of all sessions happen together, and no session starts.
- [ ] Of two simultaneous requests with one code, one responds 204 and the other 401.
- [ ] A code that is withdrawn or an employee who is deactivated while the password is being hashed gives 401, and the password stays the same.
- [ ] After 100 responses with 401 to one IP address in 15 minutes, the endpoint responds 429 with the same headers as sign-in and the same rules for proxies and IPv6. Responses with 204 and 400 do not count.

Withdrawal:

- [ ] A successful reset, a password change and a deactivation withdraw all codes of the employee.
- [ ] A deactivation or a lost role of an administrator withdraws all codes that they issued. The codes do not work again after the activation or the return of the role.
- [ ] A change of the role of the employee who has the code does not withdraw it.

Transition:

- [ ] `POST /auth/password-reset/request` responds 401 without a session and 404 with one.
- [ ] A new migration deletes the present reset links and keeps the employees, passwords, sessions and all other data. A test applies it to a database of the previous version: the old link gives no access, and the old password and session still work.
- [ ] `PASSWORD_RESET_URL` is removed from the configuration, the example configuration and the documents. A value that is still set is ignored. SMTP still sends confirmation codes without it.

Checks and documents:

- [ ] One test covers the whole path over the API: an employee without confirmed contacts signs in and uses the API within their role; an administrator issues a code (201); the employee sets a password (204); the old session gets 401, the old password 401 and the new password 200; the same code gets 401.
- [ ] The log records an issued code and a successful reset with the ids of the employee and the administrator, and never the code, the password or a contact.
- [ ] The tests of the public request and the links are replaced with tests of the new rules.
- [ ] The README describes both endpoints, the rules of the codes and the duty to check the employee's identity. The service setup guide no longer describes the link and its page.
