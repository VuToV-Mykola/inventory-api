## Agent skills

### Issue tracker

Issues and specs live as local markdown files under `.scratch/<feature-slug>/`, committed to git. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Checks before a commit

Before every commit, including one that changes only documents, run the same checks as CI: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`. Biome also checks the formatting of Markdown files, including those in `.scratch/`. Commit only when all of them pass. After a push, check the CI result.

## Ticket completion

After `implement`, a ticket waits for the user's review. Mark it complete only when the user says the review has passed. Then:

1. Commit all of the ticket's uncommitted changes.
2. Close the ticket in its tracker:
   - **Markdown file**: set its `Status` to `done`, commit that change, then push the commits.
   - **GitHub Issues**: push the commits, then close the issue.

Write commit messages in English, in Conventional Commits format. In a ticket's commits, include its number and name (e.g. `01-register`), or the issue number for GitHub Issues.

After the last ticket of a feature, archive its spec:

- **Markdown file**: set the `Status` of `spec.md` to `done`. Keep the feature folder in place, because the project mentor reviews it.

## Completed features

Do not read the spec or tickets of a completed feature, one whose `spec.md` has the `Status` `done`, unless the user asks for it. They describe past decisions and can be out of date. Rely on the code, `README.md`, `GLOSSARY.md` and `docs/adr/`.
