# what-breaks

Maps what a change could damage before you make it, and classifies the blast radius.

## Reach for it when

- You are about to touch shared infrastructure such as auth, a database or messaging.
- You must change a high-churn module you do not fully understand.
- Someone asks "what could go wrong?".
- A change that speeds up one team may move the queue to another.

## Say this

```text
I need to change the payments API response format at Garvey. The billing dashboard and the reconciliation job both read it. What breaks?
```

## What you get

- A dependency trace: who calls this, what it calls, what data flows through.
- A classification: CONTAINED, ADJACENT, SYSTEMIC or IRREVERSIBLE.
- A declaration: what is affected, data impact, rollback, monitoring and time to detect.
- The checks required before merge for that classification.
- For systemic or irreversible changes, the 2am test: who gets woken, what they see and what they can do.

In a bound engagement these land in `decisions.md`, `risks.md` and `terrain.md`.

## It's working if

- The declaration exists before the code does.
- It lists readers and writers outside the repository, or the question to ask the team about them.
- If the blast radius grew during the work, the classification was updated.

## Limits

- From notes alone, the classification is its reading and the checks are proposals.
- Webhooks, cron jobs and reporting pipelines may not appear in the code. You must ask the team.
- It plans the rollback. It does not test it.

## Works with

- [rollback](rollback.md) to rehearse the recovery path.
- [review](review.md) for the change itself.
- [ship](ship.md), which carries the monitoring into release.
