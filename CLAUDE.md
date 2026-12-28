## Agent skills

- When you read or write a spec or ticket, follow `docs/agents/issue-tracker.md`.
- When you triage a ticket, use the labels in `docs/agents/triage-labels.md`.
- When you explore the code or name a domain concept, follow `docs/agents/domain.md`.

## Commits

- Before every commit, including one that changes only documents, run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`. Commit only when all of them pass.
- After a push, check the CI result.
- When you commit work on a ticket, include its number and name in the message, e.g. `01-register`.
- Commit the code of a ticket together with its tests.

## Tickets

- When you finish `implement`, leave the ticket open until the user says that the review has passed. Then commit its changes, set its `Status` to `done`, commit that and push.
- Close tickets one at a time, each with its own closing commit.
- When you close the last ticket of a feature, set the `Status` of its `spec.md` to `done`. Keep the feature folder in place: the project mentor reviews it.
- When a feature's `spec.md` has the `Status` `done`, do not read its spec or tickets unless the user asks. Rely on the code, `README.md`, `GLOSSARY.md` and `docs/adr/`.
