# Sessions are stored in the database

Employees are authenticated by a random token in a cookie, and each token is recorded as a session in SQLite. We chose this over self-contained tokens such as JWT because the shop must be able to withdraw access at once when an employee leaves: deleting the record is enough. The project has no cache such as Redis, and one small shop does not need it.

## Considered Options

- **JWT**: no database read per request, but a token stays valid until it expires. Withdrawing it earlier needs a list of revoked tokens, which is a session table again.
- **Sessions in Redis**: faster reads, but another service to run.

## Consequences

- Every authenticated request reads the database. Sessions must not be cached in memory, or withdrawal stops being immediate.
- The database holds only a hash of each token, so a leaked database file does not give access to sessions.
