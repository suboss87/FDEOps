# build

Implements one complete slice of agreed behavior through the real entry point and shows evidence that it works.

## Reach for it when

- The outcome and acceptance checks are agreed and the code needs writing.
- The customer needs a first working slice in their repository.
- The slice includes a user interface that must fit their design system.

## Say this

```text
In Northstar's repo, failed imports must be recoverable. Take one failed import through the existing retry action to a persisted result. Their tests run with make test.
```

## What you get

- A change in the customer's repository that follows their conventions and reuses their services, fixtures and tests.
- Automated coverage where it is feasible, including the failure path.
- A completion report: the behavior implemented, the paths changed, the evidence, the checks that did not run, the limits and any decision needed.

When `@fde` coordinates the work, implementation and verification are recorded in the existing decisions and delivery records.

## It's working if

- The slice runs through the real entry point to a persisted result. A new button alone does not count.
- Test expectations come from the agreed behavior, not from the implementation.
- Checks that did not run are listed.

## Limits

- Passing tests do not establish deployment or customer acceptance.
- It commits, opens a pull request or merges only when your workflow authorizes it.
- It asks before it edits a path listed under "Do not change without asking".

## Works with

- [integrate](integrate.md) when the slice crosses a system boundary.
- [review](review.md) for substantial or risky changes.
- [qa](qa.md) to exercise the journey end to end.
