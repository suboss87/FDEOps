# connect

Sets up or diagnoses read access to a notes, chat or document source, using the tools your agent host already has.

## Reach for it when

- You ask for yesterday's Kesterman call and the agent says it has no notes tool.
- The chat connector is in your config, but every read of the #kesterman-pilot channel comes back empty.
- Before a pull, you want to know which of your notes, chat and document tools the agent can read today.

## Say this

```text
I need the Kesterman pilot call from 4 March in my notes tool and the #kesterman-pilot thread from that day. Can you read them? If not, set up what is missing or tell me what to export.
```

## What you get

- What is connected and which read was verified.
- Any access gap, stated specifically.
- A file or paste alternative when access is blocked.

No customer record is needed for setup.

## It's working if

- Each source is listed on its own as connected, read verified or not connected.
- A verified read names the item it fetched, such as the meeting title and date or the channel and date range.
- A blocked source comes with the specific gap and a file or paste alternative.

## Limits

- FDEOps bundles no source login and installs no connector silently.
- Credentials stay in the host's secret storage. They never go into a prompt or a customer record.
- It does not write customer records, sync in the background or post back to the source.

## Works with

- [ingest](ingest.md) to turn a pull into reviewed record updates.
- [debrief](debrief.md) for short notes you paste directly.
- [fde](fde.md) to select the customer record first.
