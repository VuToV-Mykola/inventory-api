# 02: Check the session and role before every write

**What to build:** A request that is in progress when its author loses their session or their permission is refused, and nothing changes. This applies to every write that depends on a role: registration, contact correction, activation, deactivation, product changes and the recording of movements. It makes the later role change safe.

**Blocked by:** 01 (Remove the general contact check).

**Status:** ready-for-agent

- [ ] If the session ends during the request for any reason, such as sign-out, deactivation, a password reset or expiry, the response is 401 and nothing changes.
- [ ] If the employee's role no longer allows the action, the response is 403 with `Your role does not allow this action` and nothing changes.
- [ ] If the new role still allows the action, the request succeeds.
- [ ] The check and the write are in one transaction that locks writing from the start.
- [ ] The 401 and 403 responses come before 400, 404 and 409, also when the change happened while the request body was arriving.
- [ ] A refusal does not reveal which usernames, contacts or product names are taken.
- [ ] A repeated movement request with a used key follows the same check.
- [ ] One shared check serves employees, products and movements. It replaces the check that covers only deactivation.
- [ ] The roles allowed for each action and all responses to requests without such a change stay the same.
- [ ] Two administrators who deactivate each other at the same time leave one of them active.
- [ ] Tests use the HTTP API. No endpoint changes a role yet, so they change it in the database during the request, in the way that the present tests reproduce a deactivation.
- [ ] The README describes the responses to a session or role that changes during a request.
