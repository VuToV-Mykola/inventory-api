# Inventory

Inventory management for a small shop: who works with the stock and what they do with it.

## Language

### People

**Employee**:
A person whom the shop has on record as working, or having worked, for it. Every employee has exactly one role: administrator, manager or worker.
_Avoid_: User, account, member

**Administrator**:
An employee who registers other employees, controls their access and keeps the list of products. An administrator does not record movements.
_Avoid_: Admin user, superuser, owner

**Manager**:
An employee who oversees the shop's employees and can see who they are, but does not control their access. A manager also keeps the list of products and records movements.
_Avoid_: Supervisor, administrator

**Worker**:
An employee who works with the stock: records movements, but does not change the list of products.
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

### Stock

**Product**:
A kind of goods that the shop keeps in stock, with a name, an SKU and a unit of measure. No two products have the same name, even if one of them is archived.
_Avoid_: Item, article, goods

**SKU**:
The code that identifies one product. The system assigns it; employees do not choose it.
_Avoid_: Article number, product code, barcode

**Unit of measure**:
The unit in which a product is counted, chosen from a fixed list. It determines whether a quantity can be fractional.
_Avoid_: Measure, dimension

**Movement**:
A change in the stock of one product, recorded by an employee: either a receipt or an issue. A movement is never changed or deleted; a mistake is corrected by an opposite movement.
_Avoid_: Transaction, operation, stock change

**Receipt**:
A movement that brings a quantity of a product into stock.
_Avoid_: Delivery, purchase, income

**Issue**:
A movement that takes a quantity of a product out of stock for any reason, such as a sale, damage or the shop's own use.
_Avoid_: Write-off, sale, shipment

**Stock level**:
The quantity of a product in stock now: all its receipts minus all its issues. It is never negative.
_Avoid_: Balance, remainder

**Archiving**:
The withdrawal of a product that the shop no longer trades in. Only a product with a stock level of zero can be archived. The product and its movements stay on record.
_Avoid_: Deletion, deactivation

**Restoration**:
The return of an archived product to trade, with the same SKU and movements.
_Avoid_: Activation, unarchiving
