# prioritize

Sorts a long list of "urgent" initiatives into at most three for now, with explicit deferrals.

## Reach for it when

- Garvey's CTO, product lead and CISO each sent "P0" items this week, and you have one engineer until June.
- The roadmap lists twelve initiatives for an eight-week phase.
- The CEO says "add the partner portal now" and the Now lane is already full.

## Say this

```text
Garvey, phase ends 30 June. Capacity: me and one engineer, Lena. Twelve initiatives in roadmap.xlsx, all P0 or P1, including the payment API rewrite (CTO), customer dashboard (Product) and SOC2 evidence (CISO). Pick the three for now.
```

## What you get

- The full list with who asked.
- A score per item: impact, dependency and cost of delay.
- Three lanes: Now (three at most), Next and Later.
- A kill or defer table: the item, why not now and who accepted.

In a bound engagement it updates the Now, Next, Later section in `decisions.md`.

## It's working if

- Each item shows its three scores and the total, and Now has three items or fewer that fit the capacity you stated.
- Each deferral names who accepted it and when, or reads `pending`.
- An addition shows what it displaces or costs, and who decides.

## Limits

- Three is a maximum. Now can be empty if nothing can start.
- Score bands are a starting point. High-scoring blocked work waits.
- An override cannot create capacity or waive a permission. It does not invent a schedule to support a choice.

## Works with

- [score-use-cases](score-use-cases.md) for the evidence behind each item.
- [scope](scope.md) when the list grew from added requests.
- [plan](plan.md) to sequence the Now lane.
