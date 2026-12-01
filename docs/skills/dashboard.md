# dashboard

Shows status across your saved customer records and says which engagement needs you first.

## Reach for it when

- You run several customers and it is Monday morning.
- You want the fieldbook page for one customer or for all of them.
- You need to decide which customer gets tomorrow morning.

## Say this

```text
Where am I across all my customers? Which one gets tomorrow morning, and why?
```

## What you get

- Per engagement: phase, the real problem against the original brief, the definition of success, the top risk, the last action and next step, value so far and a trust signal.
- A triage order and one paragraph on the most urgent item.
- A local HTML fieldbook rendered by the `fde` CLI from the records. It opens in a browser, works offline and redacts `<private>` notes.

## It's working if

- The order is red trust first, then overdue risks, then stalled delivery.
- An engagement with no dated signal shows `new`. Empty is not green.
- Empty fields stay empty. Nothing is padded.

## Limits

- It needs existing engagement records. It does not create a missing history.
- It reads each customer on its own and never merges two.
- The page is a generated view, not a source of truth. It approves nothing.

## Works with

- [switch-clients](switch-clients.md) to move to the customer it puts first.
- [fde](fde.md) to create and maintain the records it reads.
- [readout](readout.md) for the update a red signal calls for.
