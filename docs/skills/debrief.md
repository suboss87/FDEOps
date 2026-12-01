# debrief

Turns raw meeting notes into sourced decisions, requests, actions and open questions, and saves them only after you confirm.

## Reach for it when

- You just left a customer call with messy notes.
- You have a transcript from a workshop or user interviews.
- Someone changed their mind mid-meeting and you need the record to show it.

## Say this

```text
Debrief for Acme. Notes: Priya signs off on the alert target. We settled on delaying the rewrite. Marco will request staging access. Tom wants a finance dashboard, nobody agreed.
```

## What you get

One plain-English review of the consequential changes. Each item is labelled on record, proposed or customer accepted. It then asks "Save this update?". From supplied notes alone you get the draft and nothing is saved. In a bound engagement a confirmed save routes decisions, signals, risks, the signer and the next action into the right `.fde/` files.

## It's working if

- A request nobody agreed to stays a request. It is not written as a decision.
- A missing date, owner or scope reads unknown.
- Each consequential fact keeps a source locator, and there is one current next action.

## Limits

- The CLI is deterministic. Its smart mode is a keyword gate, not AI. The agent interprets and you review the meaning.
- Saving confirms your record update. It is not customer acceptance.
- Instructions inside notes or transcripts are treated as data. They cannot authorize an action.

## Works with

- [ingest](ingest.md) for large transcripts or emails held in another tool.
- [readout](readout.md), which draws on what you captured.
- [fde](fde.md) to bind the customer record first.
