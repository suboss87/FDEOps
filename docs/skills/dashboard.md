# dashboard

Shows status across your saved customer records and says which engagement needs you first.

## Reach for it when

- It is Monday 8:00, you run Acme, Garvey and Kesterman, and you cannot say which one needs you first.
- Garvey's sponsor has not replied in nine days and you want to know whether the record supports the worry.
- Your manager wants status on all three customers by noon.

## Say this

```text
Monday status across Acme, Garvey and Kesterman. Which one gets tomorrow morning, and why? Then open the fieldbook.
```

## What you get

- Per engagement: phase, the real problem against the original brief, the definition of success, the top risk, the last action and next step, value so far and a trust signal.
- A triage order and one paragraph on the most urgent item.
- A local HTML fieldbook rendered by the `fde` CLI from the records. It opens in a browser, works offline and redacts `<private>` notes.

## It's working if

- Each customer shows a trust signal, and one with no dated `[signal:]` entry reads `new`.
- The top item names the customer, the reason from its record and what ignoring it costs this week.
- The reply names the generated file, such as `fieldbook.html` for all customers, and empty fields stay empty.

## Limits

- It needs existing engagement records. It does not create a missing history.
- It reads each customer on its own and never merges two.
- The page is a generated view, not a source of truth. It approves nothing.

## Works with

- [switch-clients](switch-clients.md) to move to the customer it puts first.
- [fde](fde.md) to create and maintain the records it reads.
- [readout](readout.md) for the update a red signal calls for.
