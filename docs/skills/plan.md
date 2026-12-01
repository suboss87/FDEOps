# plan

Sequences an understood outcome into slices that each have an owner, an acceptance check and a stop condition.

## Reach for it when

- Scope is understood and the work needs an order.
- The sponsor asks "how long, how much?".
- The engagement is a migration from one system to another.
- A premise behind the current plan changed.

## Say this

```text
Acme: discovery showed the reconciliation job is unowned. Success is that failures reach a named person within 15 minutes. Plan the next three weeks.
```

## What you get

- For one bounded slice: the slice, its boundary, a success and failure check, and any blocker.
- For several slices: Now, Next, Later and a kill list. Each Now task states what it delivers, happy-path and unhappy-path acceptance, what it touches, the risk, a "Kill if" line, the verification, the value promised, the baseline and the acceptance owner.
- Estimates as a three-point range with named assumptions.
- For a migration: compatibility order, cutover, recovery and phase acceptance.

In a bound engagement the plan is proposed for `decisions.md`.

## It's working if

- Every Now task has written happy-path and unhappy-path criteria.
- Every Now task has a "Kill if" line.
- An estimate is a range, never one number.

## Limits

- A plan is not approval to build. Missing acceptance criteria block the commitment, not the draft.
- "Who accepted" stays `pending` until a named person accepts with a dated source.
- One authorized, bounded change does not need a plan. Go to build.

## Works with

- [options](options.md) when the approach is not yet chosen.
- [prioritize](prioritize.md) to decide what goes in Now.
- [build](build.md) to implement the first slice.
