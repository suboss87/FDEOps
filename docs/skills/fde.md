# fde

Keeps the engagement record for a customer and picks the task skill that fits, so you describe the work in plain words.

## Reach for it when

- You start or resume work for a named customer and want decisions to carry between sessions.
- You are not sure which task skill fits: "Garvey's sponsor wants a Friday update and the retry fix is half done."
- You ask what was agreed, or what to know before a meeting.
- You ask how something connects, who owns a term, or what the record is missing.
- The work crosses several tasks: a POC, a code change, a staging proof and a go-live.

## Say this

```text
@fde this is Garvey Payments. I just left the kickoff with Priya. Notes below. What do we know, and what is the next step?
```

## What you get

The output of the task it selects. For an ongoing engagement you also get a short playback from the record and proposed record updates. The record is local Markdown at `~/fde-engagements/<customer>/.fde/`. The agent runs the local `fde` CLI; you type no commands.

For "how does X connect?" or "what is missing?", it reads the engagement map (`fde graph`). It names the file behind each link and marks unconfirmed links. When nothing matches, it says NOT IN THE RECORD and does not guess.

## It's working if

- It names the customer it is bound to before it reads or writes a record.
- It asks "Save this update?" before a consequential record change.
- It keeps implemented, verified, deployed, measured and accepted as separate claims.

## Limits

- Ordinary code edits in a repository with no engagement do not trigger it.
- A saved record is not customer acceptance.
- The CLI is local: Git and file reads, no network, no AI. Masking covers common patterns such as emails and phone numbers. It does not detect names, so sensitive prose belongs in `<private>` blocks.

## Works with

- [brief](brief.md) to frame a new engagement.
- [debrief](debrief.md) to capture a meeting into the record.
- [dashboard](dashboard.md) to see status across customers and open the engagement map.
