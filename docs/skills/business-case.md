# business-case

Builds a one-page investment case with visible arithmetic, starting from what the problem costs today.

## Reach for it when

- Priya says "finance won't fund phase 2 without a number", and all you have is "two bad mornings since March".
- The CFO asks for payback, and the saving is staff hours, not cash that leaves the budget.
- The POC passed and the sponsor must defend the budget at the 30 June planning round.

## Say this

```text
Acme phase 2. Two silent reconciliation failures since March, each a day of manual work for finance (Marco's sheet, reality.md). Phase 2 is six weeks of my time. Build the business case; Priya's CFO reads it.
```

## What you get

- One page: cost of the problem, investment, return, payback, sensitivity, risks and a recommendation.
- A driver chain the sponsor can trace, with units and sources.
- The one or two drivers that swing the result, with thresholds.

In a bound engagement it lives in `business-case.md`.

## It's working if

- The first line is the cost of doing nothing, with its source, such as `reality.md`.
- Each driver shows a unit and a source, and capacity value and cash savings are on separate lines.
- Payback is a number of months from cash benefit, or reads "not established".

## Limits

- It will not adjust assumptions to reach a number someone wants.
- An unknown cost stays unknown.
- You do not set the price. Your evidence shows which pricing model is possible.

## Works with

- [poc](poc.md), which starts the case this extends.
- [options](options.md) when the case compares approaches.
- [board-memo](board-memo.md) to present the case upward.
