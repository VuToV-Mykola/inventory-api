# Agent instructions

Status: ready-for-agent

## Problem Statement

The project mentor reviews the instructions for agents in `CLAUDE.md`. Commit `790169f` renamed its first heading from `## Agent skills` to `## Agent docs`, and the mentor asks for the original name.

The review also found three habits that make the history hard to follow: fixes after a ticket was closed, several tickets closed with one commit, and a ticket commit without both code and tests. The instructions cover only the first one.

## Solution

The heading is `## Agent skills` again. The instructions also say that tickets are closed one at a time and that the code of a ticket is committed together with its tests.

## User Stories

1. As the project mentor, I want the first heading to be `## Agent skills`, so that the block has its agreed name.
2. As the project mentor, I want each ticket to have its own closing commit, so that I can see when its review passed.
3. As the project mentor, I want the commit of a ticket to contain its code and its tests, so that I can review them together.
4. As the project owner, I want agents to read these rules at the start of their work, so that I do not have to repeat them.
5. As an agent, I want the links to the issue tracker, triage labels and domain documents to stay the same, so that I still find them.
6. As an agent, I want the review rule to stay the same, so that I do not close a ticket before its review.

## Implementation Decisions

- The heading `## Agent docs` becomes `## Agent skills`. The content of the block does not change.
- The section `## Tickets` gets a rule: close tickets one at a time, each with its own closing commit. The closing commit is the one that sets the `Status` to `done`; the changes of the ticket are committed before it.
- The section `## Commits` gets a rule: commit the code of a ticket together with its tests.
- The rule about the review keeps its text. It already says that a ticket is closed only after its review and that its changes are committed first, so the new rule does not repeat this. The section `## Commits` already asks for the ticket number.
- The history is not rewritten. The commits that the mentor named stay as they are.

## Testing Decisions

- The feature changes only a document, so it needs no automated test.
- The check is the difference from `main`: one changed heading and two new rules. Lint, type check, tests and build pass.

## Out of Scope

- Other changes to the wording or structure of `CLAUDE.md`.
- The documents for agents that `CLAUDE.md` links to.
- Hooks or other tools that enforce the rules.

## Further Notes

- This feature covers remark 1 and the recommendations of the mentor. Remarks 2 and 3 belong to `current-access-rules` and `shared-request-rules-tests`.
- The three features change different files, so their branches can be merged in any order.
