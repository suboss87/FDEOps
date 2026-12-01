# test-assumptions

Pulls the unproven claims out of a brief, ranks them by what breaks if they are wrong and gives each critical one a test.

## Reach for it when

- Priya says "finance will act on the alert, obviously", and nobody has sent finance an alert.
- The brief says "the API is the bottleneck", and your trace shows most of the wait in the database.
- The CTO says "we just need to add a field" to an old billing system.

## Say this

```text
Acme brief.md and reality.md attached. Priya says finance will act on any reconciliation alert. Tom estimates the work at two weeks. Pull out the assumptions, rank them and tell me which to test first.
```

## What you get

One register table: assumption, kind, blast radius (CRITICAL, LOAD-BEARING or CONVENIENCE), test, status and evidence. Each critical assumption gets one test. The cheapest test of the highest blast radius goes first. In a bound engagement the table lives in `assumptions.md`.

## It's working if

- Each row is FACT, CONVENTION or UNKNOWN, and each FACT cites a dated receipt, a measurement or a file.
- Each CRITICAL row has a test with an effort and an evidence threshold.
- The first test named is the cheapest critical one, and the reply names the commitment that waits on it.

## Limits

- All assumptions may hold. It does not invent a contradiction to look skeptical.
- An open critical assumption blocks the commitments that depend on it. It does not block a provisional plan.
- You present it: evidence first, then the question.

## Works with

- [discover](discover.md) for the evidence the register draws on.
- [poc](poc.md) to run a test that needs a prototype.
- [plan](plan.md), which copies each kill observation onto its tasks.
