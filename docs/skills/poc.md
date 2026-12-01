# poc

Runs a small, time-boxed experiment against the one belief that kills the project if it is wrong, with pass and fail written first.

## Reach for it when

- Dana at Kesterman says "show me it works on our tickets before I fund the build", and the meeting is Friday.
- The agent idea depends on one belief nobody has checked: that past tickets are labelled well enough to route on.
- Nobody has asked whether Kesterman's security policy allows external model calls.

## Say this

```text
Kesterman POC, decision with Dana on Friday 7 March. Killer belief: the last 500 tickets in tickets-q4.csv are labelled well enough to route on. Write pass and fail first, then build the smallest test.
```

## What you get

- The killer assumption, named with you.
- Pass and fail lines written before the build.
- A verdict with evidence, and a three-sentence case if you proceed.

In a bound engagement these land in `prototype-log.md` and `business-case.md`.

## It's working if

- `prototype-log.md` has three lines written before the build: what you will do, the result that kills it and the result that keeps it.
- The verdict reads proceed, pivot, stop or inconclusive, and cites the observed result against the kill line.
- Simulated inputs are labelled, and a claim about users cites an observed task attempt, not the sponsor's reaction.

## Limits

- A green check on synthetic data is not a validated solution.
- A working demo does not establish production readiness or customer acceptance.
- A blocked data source sends you back to discovery.

## Works with

- [test-assumptions](test-assumptions.md) to find the killer assumption.
- [options](options.md) when the POC tests a recommended option.
- [plan](plan.md) to carry the evidence into delivery.
