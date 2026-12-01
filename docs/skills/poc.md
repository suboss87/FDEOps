# poc

Runs a small, time-boxed experiment against the one belief that kills the project if it is wrong, with pass and fail written first.

## Reach for it when

- The sponsor wants to see something before funding the build.
- A direction needs a check before you commit real build time.
- An AI idea depends on data quality, latency or whether external model calls are allowed.

## Say this

```text
Kesterman wants an agent to triage support tickets. The belief that could kill it: their ticket history is clean enough to route on. Set up a POC I can show Dana this week.
```

## What you get

- The killer assumption, named with you.
- Three lines written before any build: what you will do, the result that kills the option, the result that keeps it alive.
- The minimum build that tests it, shortcuts labelled.
- A verdict with evidence: proceed, pivot, stop or inconclusive.
- If you proceed, a three-sentence case for the person who can say yes or no.

In a bound engagement these land in `prototype-log.md` and `business-case.md`.

## It's working if

- The pass and fail lines exist before the code does.
- For a claim about people, an affected user tried the task. A sponsor who liked the demo is not counted as evidence.
- A killed prototype is logged with what it taught.

## Limits

- A green check on synthetic data is not a validated solution.
- A working demo does not establish production readiness or customer acceptance.
- If a data source it needs is blocked, it stops and sends you to discovery.

## Works with

- [test-assumptions](test-assumptions.md) to find the killer assumption.
- [options](options.md) when the POC tests a recommended option.
- [plan](plan.md) to carry the evidence into delivery.
