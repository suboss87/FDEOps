# runbook

Writes an operating guide for the person who handles the failure, built from verified procedures.

## Reach for it when

- The customer team must run the system without you.
- On-call asks "what do I do when this alert fires?".
- A successor takes over and needs the operating steps.

## Say this

```text
Write the runbook for Acme's reconciliation job. Known failure: the job exits 0 on a failed run. Marco re-runs it by hand each morning. Platform is the proposed owner.
```

## What you get

An operating guide with a status of Draft or Verified, and only the sections that apply:

- Normal operation and how to check it.
- Known failure modes: symptom, evidence, cause, action, validation and escalation.
- Deploy and recover, with permissions and the expected result.
- Monitor and escalate: the signal, its meaning and the response.
- Open readiness gaps.

In a bound engagement it proposes updates to `handoff.md`.

## It's working if

- Each procedure reads verified, with environment and date, or unverified.
- A failure with no known cause stays an investigation item. It does not get a made-up repair.
- The operating owner is marked confirmed or proposed.

## Limits

- It does not invent commands. It uses verified commands or a source link.
- A request for a document does not authorize a production or destructive drill.
- A written guide is not proof of readiness. Handoff covers that decision.

## Works with

- [handoff](handoff.md) for the ownership and acceptance decision.
- [rollback](rollback.md) for a tested recovery procedure.
- [ship](ship.md), which names the runbook at the release gate.
