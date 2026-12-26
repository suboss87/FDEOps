# score-use-cases

Ranks competing use cases on value, urgency, feasibility, data readiness and sponsor alignment, and lists blocked ones separately.

## Reach for it when

- The customer says "we want to do everything".
- Five candidate problems compete for one team.
- The technically interesting problem is pulling attention from the high-value one.
- A senior stakeholder's favourite project looks weak on evidence.

## Say this

```text
Garvey has three candidates: fix payment reconciliation, redesign the ops dashboard, ML fraud detection. Score them from my discovery notes and recommend where to start.
```

## What you get

- A go-gate check per candidate: real pain, bounded scope, countable value, data readiness and a named owner.
- A table with five ratings from 1 to 5 and, for each eligible candidate, one line that says why it sits where it does. There is no computed score.
- Blocked candidates listed apart, each with the owner who can clear the block.
- If one uncertain input could reverse the order, the alternative ranking and the smallest check that settles it.

In a bound engagement the table goes to `reality.md`.

## It's working if

- A dimension with no evidence reads `unknown`. It is not guessed.
- Blocked candidates are listed, not ranked.
- The recommendation is argued in words. It never says "the model says".

## Limits

- The scores are an ordinal discussion aid. They are not calibrated estimates of value.
- A high rating cannot override a hard constraint or a missing permission.
- The decision-maker may override the ranking. It logs the choice and the trade-off; an unconfirmed choice stays proposed.

## Works with

- [discover](discover.md) for the evidence behind each score.
- [prioritize](prioritize.md) to fit the winners into real capacity.
- [poc](poc.md) to test the top candidate.
