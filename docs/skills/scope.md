# scope

Checks an "also can you" request against what was agreed and recommends what to do with it, with the trade-off.

## Reach for it when

- Mid-build, a stakeholder says "while you're in there, could you also...".
- A new person starts asking for features the sponsor never mentioned.
- Small additions have piled up and the date has not moved.
- The engagement is fixed-price and a request changes the acceptance criteria.

## Say this

```text
At Northstar we agreed to send missing-document reminders. Sales now wants cases auto-rejected after 48 hours and calls it a small rule. Is that in scope, and what do I reply?
```

## What you get

- A scope receipt: who asked, the request in their words, the impact, the authority and a status.
- A recommended disposition: this phase, next phase, separate engagement, or decline.
- The decision needed, and from whom.
- A short reply you can send to the customer.

In a bound engagement the receipt goes to `decisions.md`. `success.md` changes only when a scope change is explicitly agreed.

## It's working if

- It compares the request with the actual agreement before it labels it.
- An unapproved request has status `proposed`. It is not logged as an agreed change.
- Impact is an estimate with its assumptions, or says unknown.

## Limits

- It recommends. The real scope decision-maker decides.
- "Next phase" is a proposal. It is not a promise to the customer.
- An empty log does not prove scope is holding.

## Works with

- [prioritize](prioritize.md) when the additions need an order.
- [who-decides](who-decides.md) to check the requester's authority.
- [plan](plan.md) to update the sequence after an agreed change.
