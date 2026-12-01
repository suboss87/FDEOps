# test-assumptions

Pulls the unproven claims out of a brief, ranks them by what breaks if they are wrong and gives each critical one a test.

## Reach for it when

- Someone says "we just need to..." about a complex system.
- The customer is sure about the solution and vague about the problem.
- Discovery shows the code disagrees with the brief.

## Say this

```text
Acme's plan assumes finance will act on a reconciliation alert. Nobody has checked. Pull the assumptions out of this brief and tell me which one to test first.
```

## What you get

One register table: assumption, kind (FACT, CONVENTION or UNKNOWN), blast radius (CRITICAL, LOAD-BEARING or CONVENIENCE), how to test it, status and evidence. Each critical assumption gets one specific test with effort and an evidence threshold. The test with the highest blast radius and the lowest cost goes first. In a bound engagement the table lives in `assumptions.md`.

## It's working if

- Every FACT points to a dated receipt, a measurement or the repository. A fact with no receipt is listed as UNKNOWN.
- Each critical row has a test, not a discussion.
- It tells you which dependent commitment must wait and which work can continue.

## Limits

- All assumptions may hold. It does not invent a contradiction to look skeptical.
- An open critical assumption blocks the commitments that depend on it. It does not block a provisional plan.
- You present the result to the customer: evidence first, then the question.

## Works with

- [discover](discover.md) for the evidence the register draws on.
- [poc](poc.md) to run a test that needs a prototype.
- [plan](plan.md), which copies each kill observation onto its tasks.
