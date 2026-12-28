# 02: Reset an administrator's password on the server

**What to build:** An administrator who forgot their password, has no confirmed contact and has no other administrator to ask resets it with an interactive command on the server. They keep their record, and nobody creates another administrator.

**Blocked by:** 01 (Reset a password with a code from an administrator).

**Status:** ready-for-agent

- [ ] The command is `npm run password:reset`, and `npm run password:reset:prod` for the compiled build. It needs an interactive terminal.
- [ ] It asks for a username, email address or phone number, shows whose record it found, and changes nothing without a confirmation.
- [ ] It asks for the new password twice and does not display it. The password cannot be passed as an argument. The rules for the password are those of registration, and two different passwords are asked for again.
- [ ] An unknown login, a manager, a worker and a deactivated administrator are refused, and nothing changes.
- [ ] The role and the activity are checked again in the transaction of the write. If the administrator lost either of them after the confirmation, nothing changes.
- [ ] The new password, the end of all sessions and the withdrawal of all reset codes of this administrator happen together.
- [ ] The command creates no record and does not change the role, the status, the contacts or their confirmation.
- [ ] A test proves the result over the API: the old session gets 401, the old password 401, a reset code issued earlier 401, and the new password 200.
- [ ] The log or the output of the command never contains the password.
- [ ] The README describes the command, and it replaces the advice to create another administrator when nobody can sign in.
