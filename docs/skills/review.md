# review

Reviews a diff against what was agreed and reports findings, each with a location, a trigger and an impact.

## Reach for it when

- A pull request is about to merge into the customer's repository.
- The diff grew beyond what was agreed.
- A reviewer left comments and you need to know which ones hold.
- The change touches authorization, tenant data or a migration.

## Say this

```text
Review the diff on branch retry-fix against main in Garvey's repo. Agreed behavior: one retry, no duplicate shipment. Is it safe, and is it only what we agreed?
```

## What you get

- What was reviewed: repository, base and head revision, and working-tree changes.
- The review source: self-check or independent review.
- A scope check for each logical change against the agreed intent.
- Findings by impact, each with path or line, a concrete trigger, the failure and a focused correction.
- Verification evidence and remaining limitations.

## It's working if

- It states the base and head revision it read.
- Each finding has a location and a failure condition. Proven bugs are apart from hypotheses.
- It calls itself a self-check unless a separate person or agent examined the change.

## Limits

- A clean review is not proof of safety, customer acceptance or release authority.
- A second pass by the same agent is still a self-check.
- It does not revert someone else's edits to make the diff smaller.

## Works with

- [build](build.md), whose changes it reviews.
- [ship](ship.md) for release readiness, which is assessed separately.
- [what-breaks](what-breaks.md) when the change touches shared systems.
