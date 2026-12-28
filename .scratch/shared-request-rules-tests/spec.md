# Tests of the shared request rules

Status: ready-for-agent

## Problem Statement

The ticket `01-shared-request-rules` of the feature `stock` moved the rules for `page`, `limit` and `id` to shared HTTP code, but its commit `4aee5db` has no tests. The rules are checked only through the endpoints of employees, products and movements. When a shared rule breaks, the tests of several domains fail, and none of them points to the rule itself.

## Solution

The shared rules get their own test. It describes which values of `page`, `limit` and `id` are accepted and what happens to the others. The rules do not change.

## User Stories

1. As the project mentor, I want the shared rules to have a test, so that the ticket has both code and tests.
2. As the project mentor, I want the commit to have the number of the ticket, so that I can connect the test with the code.
3. As a developer, I want a missing `page` and `limit` to give 1 and 20, so that the default page is certain.
4. As a developer, I want the smallest and largest accepted values to be tested, so that a moved limit is noticed.
5. As a developer, I want zero, negative, fractional and empty values to be refused, so that a list never gets an impossible page.
6. As a developer, I want forms such as `1e2` and `0x10` to be refused, so that only plain whole numbers are accepted.
7. As a developer, I want a refusal to name each invalid parameter, so that a client can correct all of them at once.
8. As a developer, I want a valid `id` to become a number, so that a domain can use it to find a record.
9. As a developer, I want an invalid `id` to give the "not found" error of the domain, so that the response is the same as for an unknown record.
10. As a developer, I want the test to fail when a rule breaks, so that I can trust it.
11. As an API client, I want the responses to stay the same, so that new tests do not affect me.

## Implementation Decisions

- Only a test is added. The shared rules, the endpoints and the existing tests do not change.
- The commit has the message that the mentor gave: `test: cover the shared request rules (01-shared-request-rules)`.
- The history is not rewritten, and the closed ticket of the feature `stock` does not change.

## Testing Decisions

- The seam is the public interface of the shared module: the page rules and the parsing of an id are called directly. The project owner agreed to this. The HTTP seam already covers the rules through the employee list, and in less detail through products and movements. It stays the main one.
- A good test here checks the result for a given value: the parsed numbers, the names and messages of the refused parameters, or the error that the caller supplied. It does not check how the rules are built.
- The test covers:
  - defaults without parameters;
  - the accepted limits: `page` 1 and the largest safe integer, `limit` 1 and 100;
  - refused values for `page`, `limit` and `id`: zero, negative, fractional, empty, text, `1e2`, `0x10` and a leading zero, and values above the maximum;
  - both parameters refused together;
  - an id at both accepted limits, and an id that is missing.
- The rules already work, so the test passes at once. To prove that it is useful, a rule is broken temporarily, the test must fail, and the rule is restored.
- Prior art: the tests of the shared error handler and of the configuration call their modules directly.
- Lint, type check, tests and build pass.

## Out of Scope

- Changes to the shared rules or their messages.
- The shared rule that checks access again after a request body arrives. A later ticket added it, and the tests of access during a request cover it.
- The check that the acting employee is active. It is not one of the shared HTTP rules.
- Changes to the existing tests of employees and stock.

## Further Notes

- This feature covers remark 3 of the project mentor.
- The ticket of this feature is also named `01-shared-request-rules`, so the number in the commit message fits both this feature and the original ticket.
