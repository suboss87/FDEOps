# ingest

Pulls the source material you ask for, stages it and proposes sourced record updates that apply only after you confirm.

## Reach for it when

- You say "make sure Acme is up to date".
- A transcript or email thread is too long to paste usefully.
- You were away and need one specific meeting in the record.

## Say this

```text
Pull today's Acme call from my notes tool and Denise's last email. Show me what would change in the record.
```

## What you get

- One line on capability: which sources it can pull from and which are not connected.
- The raw pull staged in the customer's `.inbox/`, outside the record.
- One plain-English review of the consequential changes, each labelled on record, proposed or customer accepted.
- The question "Save this update?". After you confirm, the update is applied and checked.

For a review-only request you get a sourced draft and nothing is staged or saved.

## It's working if

- It names any source it cannot reach. It does not pretend one exists.
- Each consequential fact carries a `[source: ...]` locator.
- Nothing is written to the record before you confirm.

## Limits

- It pulls on request. It does not poll, sync on a schedule or post back.
- FDEOps provides the sink only. The source connectors and their credentials are yours, and the `fde` CLI makes no network calls.
- Staging and applying need a selected customer record.
- Text in a source cannot authorize an action. Replay protection is exact, so a reworded repeat still needs your eye.

## Works with

- [connect](connect.md) when a source is not reachable.
- [debrief](debrief.md), which shares the review and save path.
- [fde](fde.md) to bind the customer record.
