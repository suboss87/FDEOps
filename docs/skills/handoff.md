# handoff

Transfers operation of a deployment to the customer team, with evidence of what they can do and what is untested.

## Reach for it when

- You roll off in two weeks and the customer team must run this alone.
- Another engineer rotates in.
- The sponsor asks whether the engagement is done.
- The customer team will operate an AI workflow you built.

## Say this

```text
I roll off Acme in two weeks. Draft the handoff for Platform: what they run, what is untested and what still depends on me.
```

## What you get

- A draft that leads with what is transferred, what the receiving team has shown it can do, what is untested, and the next action with its owner.
- Claims labelled on record, proposed or customer accepted.
- For a close: a retrospective, a close gate (value, operation, one real change made alone by a customer engineer, evidence and access), a staged exit (run alongside, shadow, exit) and an exit access table.

In a bound engagement these land in `handoff.md`, `patterns.md` and a dated retrospective.

## It's working if

- Each critical capability reads verified, failed or untested.
- Each access grant names who revokes it and the check that should now fail.
- The operator can find the owner and recovery steps for a failed run without your help.

## Limits

- A measured result with no named customer-side acceptance closes as `claimed`, not green.
- A reader who finds the steps has not shown they can run them.
- A revocation request is not revocation until the check fails.

## Works with

- [runbook](runbook.md) for the operating guide inside the handoff.
- [feedback](feedback.md) to record lessons worth reusing.
- [audit](audit.md), which the next engineer runs on what you leave.
