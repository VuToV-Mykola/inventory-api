# 01: Remove the general contact check

**What to build:** An employee of any role can use everything that their role allows right after their first sign-in, without confirming their contacts. Contact confirmation stays available to everyone, and is needed only to reset a forgotten password on their own. This ticket does not add a new way to recover a password.

**Blocked by:** None (can start immediately).

**Status:** done

- [x] One test covers the whole path: an administrator registers an employee (201), the employee signs in (200), and `GET /products` responds 200 while both contacts are unconfirmed.
- [x] An administrator, a manager and a worker without confirmed contacts can do what their role allows. An action that their role does not allow responds 403 with the existing role message.
- [x] An employee without confirmed contacts can change their password with their current password.
- [x] An employee keeps access in the same session when an administrator changes their contact.
- [x] An unknown address responds 404 to every signed-in employee, and 401 without a session.
- [x] The message `Confirm your email and phone number first` no longer exists in the API.
- [x] Employees can still confirm their own email address and phone number, with the same responses as before.
- [x] Password reset does not change: only an active employee with a confirmed email address receives a link, whatever their role. Its tests pass with the same expectations.
- [x] A new migration removes the column with the exemption of the first administrator and keeps all other data of the employees, their sessions and movements. The code no longer sets the exemption.
- [x] The tests of the old limit are replaced with tests of the new rule.
- [x] The README and the service setup guide describe the new rule, without the steps that expect 403 before confirmation.
