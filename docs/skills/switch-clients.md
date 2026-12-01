# switch-clients

Moves you from one customer's record to another's without losing the next action or mixing their information.

## Reach for it when

- You juggle two or more customers in one day.
- You must leave an unfinished fix at one customer to help another.
- The agent answered with the wrong customer's context.
- Two customers' deadlines compete for the same hours.

## Say this

```text
Park Garvey. The retry fix is half done and the staging check has not run. Switch me to Kesterman.
```

## What you get

- A checkpoint for the customer you leave: what changed, what is uncertain and the next action.
- A checked binding and a fresh sanitized packet for the customer you move to.
- A report: the selected customer, whether the selection is temporary or persistent, the next action and any unsaved update.

## It's working if

- After the switch it shows the `ENGAGEMENT:` identity and it matches the customer you asked for.
- Your working tree is left as it was. Nothing is committed or stashed for you.
- An unconfirmed update for the first customer stays a draft for that customer.

## Limits

- It needs existing records. It does not invent a customer.
- A new binding does not erase what the model already saw. Start a fresh session when a customer's policy requires isolation.
- If commitments conflict, it names the conflict and who can change priorities. It does not deprioritize a customer for you.

## Works with

- [dashboard](dashboard.md) to see which customer needs attention.
- [fde](fde.md) for work in the selected record.
- [handoff](handoff.md) when you leave a customer for good.
