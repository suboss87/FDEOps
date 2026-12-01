# plan

Sequences an understood outcome into slices that each have an owner, an acceptance check and a stop condition.

## Reach for it when

- Priya agreed the outcome, "failures reach a named person within 15 minutes", and asks what happens in the next three weeks.
- The sponsor asks "how long?" and wants one number.
- The work is "move orders from the old ERP to the new one", and both systems must run during cutover.

## Say this

```text
Acme. Outcome agreed with Priya: reconciliation failures reach a named owner within 15 minutes (baseline 4h, success.md). Marco re-runs the job by hand today. Tom wants a rewrite. Plan the next three weeks.
```

## What you get

- A short Now list. Each task says what it delivers, how it passes and fails, who accepts it and when to stop.
- Next, Later and a list of work this phase will not do.
- An estimate as a range, with its assumptions.
- For a migration: order, cutover and recovery.

In a bound engagement the plan is proposed for `decisions.md`.

## It's working if

- Each Now task names an acceptance owner, or reads "unknown - ask: who can accept?".
- Each Now task has a "Kill if" line taken from `assumptions.md` or a stated stop check.
- The estimate is a range with a named risk, such as "2-4 weeks, 6 if staging is late".

## Limits

- A plan is not approval to build.
- A deferral stays `pending` until a named person accepts it.
- One small authorized change needs no plan. Go to build.

## Works with

- [options](options.md) when the approach is not yet chosen.
- [prioritize](prioritize.md) to decide what goes in Now.
- [build](build.md) to implement the first slice.
