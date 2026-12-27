# 02: Sign-in limits

**What to build:** Repeated failed sign-ins are stopped, so a password cannot be guessed by brute force. One employee's mistakes do not lock out colleagues who share the shop's IP address.

**Blocked by:** 01 (Sign-in and protection by default)

**Status:** ready-for-agent

**Spec:** `.scratch/employee-auth/spec.md`

## Acceptance criteria

- [ ] After 10 failed attempts in 15 minutes for one IP address and login, the next attempt responds 429, even with the correct password.
- [ ] After 100 failed attempts in 15 minutes from one IP address, every sign-in from it responds 429.
- [ ] Successful sign-ins do not count.
- [ ] Letter case and phone formatting of the login do not create a new counter.
- [ ] Sign-in works again after 15 minutes.
- [ ] 429 responses use the common error shape.
- [ ] `TRUST_PROXY` sets the number of trusted proxies. With the default value, a forwarded address sent by the client is ignored.
- [ ] The README and the example environment file describe the variable and the risk of a wrong value.
- [ ] Lint, type check, tests and build pass.

## Check over the API

Against a running server with migrations applied. For plain HTTP, set `COOKIE_SECURE=false`.

1. Sign in with a wrong password 10 times: 401 each time. Sign in once more with the correct password: 429.
2. Sign in with a different login from the same address: not 429.
3. Repeat the blocked request with a made-up forwarded address header: still 429.
