# rescue

Triages an outage, a stakeholder gone quiet, a wrong brief found mid-build or a change of direction.

## Reach for it when

- Production is down and people are asking.
- The sponsor stopped replying and someone you never met is asking about the work.
- Three weeks into the build, evidence shows the brief was wrong.
- A new CTO or a budget cut moved the foundation of the engagement.

## Say this

```text
Garvey's reconciliation job has failed since 02:00 and finance is asking. I have read access to the logs. What do I do right now?
```

## What you get

- For an outage, three things: what to do now to stop it getting worse, the most likely cause on current evidence, and what must not be touched yet. Unknowns are written down.
- For a trust problem: a neutral alignment check to send through the agreed channel.
- For a wrong brief or a pivot: the evidence, the viable paths and the decision to confirm before dependent work resumes.
- Afterwards, in a bound engagement: `chaos-log.md`, new entries in `risks.md` and agreements in `decisions.md`.

## It's working if

- Its first question separates a production failure from a trust or alignment problem.
- Containment is kept apart from the root-cause fix.
- It tests one hypothesis and makes one change at a time.

## Limits

- Production containment runs under your incident authority. It does not invent permission.
- A late reply alone is not treated as an outage or as lost trust.
- It does not send outreach without your authority.

## Works with

- [debug](debug.md) for the root cause after containment.
- [rollback](rollback.md) when recovery means reverting a release.
- [who-decides](who-decides.md) when the trust problem is about ownership.
