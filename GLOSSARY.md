# Inventory

Inventory management for a small shop: who works with the stock and what they do with it.

## Language

### People

**Employee**:
A person whom the shop has on record as working, or having worked, for it. Every employee has exactly one role: administrator, manager or worker.
_Avoid_: User, account, member

**Administrator**:
An employee who registers other employees and controls their access.
_Avoid_: Admin user, superuser, owner

**Manager**:
An employee who oversees the shop's employees and can see who they are, but does not control their access.
_Avoid_: Supervisor, administrator

**Worker**:
An employee who works with the stock.
_Avoid_: Warehouse user, staff

### Access

**Registration**:
The addition of a new employee to the record by an administrator. Employees do not register themselves; only the first administrator is added without another administrator.
_Avoid_: Sign-up

**Session**:
A period of access that starts when an employee signs in and ends seven days later at the latest. Sign-out, deactivation, a password reset, or a password change made in another session ends it earlier.
_Avoid_: Token, login

**Deactivation**:
The withdrawal of an employee's access, for example when they leave the shop. The employee stays on record and can be activated again.
_Avoid_: Deletion, ban, block

**Activation**:
The return of access to a deactivated employee. It does not restore their earlier sessions.
_Avoid_: Unblocking, restoration, re-registration

**Password reset**:
The replacement of a forgotten password by an employee who proves control of their email address. It differs from a password change, which requires the current password.
_Avoid_: Password recovery, password change

**Contact**:
An employee's email address or phone number. Each belongs to one employee only.
_Avoid_: Credentials, contact details

**Contact confirmation**:
The proof by an employee that a contact belongs to them. An employee has full access only when both contacts are confirmed, except the first administrator, whose access does not depend on it. A contact changed by an administrator must be confirmed again.
_Avoid_: Verification, validation, activation
