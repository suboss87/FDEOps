# prioritize

Sorts a long list of "urgent" initiatives into at most three for now, with explicit deferrals.

## Reach for it when

- Twenty things are urgent and every stakeholder's item is P0 or P1.
- The roadmap has more items than weeks.
- Competing teams want different things from the same people.
- A senior stakeholder pushes a low-scoring item to the front.

## Say this

```text
Garvey's list: payment API rewrite (CTO), customer dashboard (Product), SOC2 work (CISO) and nine more, all P0 or P1. One engineer and me until June. What are the three for now?
```

## What you get

- The full list with who asked and the stated priority.
- A score per item: impact plus dependency plus cost of delay.
- Three lanes: Now (three at most), Next and Later.
- A kill or defer table: the item, why not now and who accepted.
- An allocation line marked proposed or agreed.

In a bound engagement it updates the Now, Next, Later section in `decisions.md`.

## It's working if

- Now holds three items or fewer and fits the capacity you stated.
- A deferral reads `pending` until a named person accepts it.
- An addition comes with what it displaces or what it costs.

## Limits

- Three is a maximum. Now can be empty if nothing can start.
- Score bands are a starting point. High-scoring blocked work waits.
- An override cannot create capacity or waive a permission. It does not invent a schedule to support a choice.

## Works with

- [score-use-cases](score-use-cases.md) for the evidence behind each item.
- [scope](scope.md) when the list grew from added requests.
- [plan](plan.md) to sequence the Now lane.
