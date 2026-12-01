# connect

Sets up or diagnoses read access to a notes, chat or document source, using the tools your agent host already has.

## Reach for it when

- You want the agent to read meeting notes, a chat thread or a document page.
- A source you expected to work cannot be read.
- You ask "what can you pull right now?".

## Say this

```text
Connect my meeting notes tool so you can read yesterday's Kesterman call. What can you pull right now?
```

## What you get

- What is connected and which read was verified.
- Any access gap, stated specifically.
- A file or paste alternative when access is blocked.
- How to ask for the next pull.

No customer record is needed for setup.

## It's working if

- Setup, connectivity and successful retrieval are reported separately.
- It tests with the smallest read you asked for. It does not widen to a whole inbox or workspace.
- It says which source is not connected.

## Limits

- FDEOps does not bundle source authentication and does not install a connector silently. The connectors are yours.
- Credentials stay in the host's secret storage. They never go into a prompt or a customer record.
- It does not write customer records, sync in the background or post back to the source.

## Works with

- [ingest](ingest.md) to turn a pull into reviewed record updates.
- [debrief](debrief.md) for short notes you paste directly.
- [fde](fde.md) to select the customer record first.
