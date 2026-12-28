# Current access rules in the employee authentication spec

Status: ready-for-agent

## Problem Statement

The spec of `employee-auth` calls four endpoints public: health, sign-in and two for a password reset. The feature `protected-password-recovery` later removed one of the reset endpoints and protected the other with a reset code, but the first spec does not say so. A reader of the first spec, such as the project mentor, sees rules that contradict the assignment and the API.

The same spec still says that employees with unconfirmed contacts have limited access. The feature `employee-administration` removed that limit.

## Solution

The spec of `employee-auth` states the access rules that apply now. Its other sections keep the original decisions, and a short note in each outdated one names the spec that replaced it. The API already works this way and does not change.

## User Stories

1. As the project mentor, I want the spec to say that only `GET /health` and sign-in are available without a session, so that I can compare it with the assignment.
2. As the project mentor, I want the spec to say that there is no self-registration, so that I know why registration is not public.
3. As the project mentor, I want a separate explanation of the reset code, so that I do not take `POST /auth/password-reset/confirm` for a public endpoint.
4. As the project mentor, I want the spec to say that `POST /auth/password-reset/request` was removed, so that I do not look for it in the API.
5. As a developer, I want the endpoint table to show the current access, so that I can rely on it.
6. As a developer, I want the spec to say that access does not depend on contact confirmation, so that I do not add the old check again.
7. As a developer, I want outdated sections to name the spec that replaced them, so that I find the current rules.
8. As a developer, I want the original decisions to stay readable, so that I understand how the project developed.
9. As an API client, I want the API to stay the same, so that a correction of documents does not affect me.

## Implementation Decisions

### Access by default

- The item about the authentication check also names the confirmation of a password reset, which runs before the check.
- The section states the current rule: without a session only `GET /health` and `POST /auth/login` are available. There is no self-registration: only an administrator registers employees.
- A separate item explains the password reset. `POST /auth/password-reset/confirm` needs no session, but it requires a single-use reset code. `POST /auth/password-reset/request` was removed, so it responds 401 without a session and 404 with one, like every unknown address.
- The item about unconfirmed contacts is replaced: access depends only on the session and the role.
- The items name the features that changed the rules, `protected-password-recovery` and `employee-administration`.

### API contract

- The row of `POST /auth/password-reset/request` is removed.
- The access of `POST /auth/password-reset/confirm` is `reset code`.
- The access of `POST /auth/password` is `any employee`.
- The item about an unusable reset token gives the current response, 401.

### Outdated sections

- A note is one or two sentences, and it names the replacing spec. The original text below it does not change.
- Notes are added where the spec describes the reset by a link or the limit for unconfirmed contacts: the solution, the user stories, the data model, contact confirmation, sign-in protection, password reset, configuration, the service setup guide, the delivery order, the seams, the live check, the coverage, the scope and the further notes.
- The `Status` of the spec stays `done`. Its tickets are records of finished work and do not change.

## Testing Decisions

- The feature changes only a document, so it needs no new automated test. The existing tests already check the described behaviour through the HTTP API: the 401 responses without a session, the reset code, the removed endpoint and access without confirmed contacts.
- Every changed statement is compared with the code and the README.
- Lint, type check, tests and build pass.

## Out of Scope

- Changes to the API, the README, the glossary, the ADRs and the OpenAPI description. They already describe the current rules.
- A public registration endpoint.
- A complete rewrite of the `employee-auth` spec.
- The specs of other features.

## Further Notes

- This feature covers remark 2 of the project mentor.
- The assignment lists registration among the endpoints without authentication. The shop registers employees through an administrator, and the mentor asked to record this rule.
