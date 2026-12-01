# rollback

Rehearses the recovery path for a planned release on staging and reports how long it took and what failed.

## Reach for it when

- A deploy is planned for the next 48 hours.
- Someone says "we can always revert".
- A previous rollback failed or took too long.
- The customer has a change-approval board and needs evidence with the ticket.

## Say this

```text
We deploy Garvey's retry change on Thursday. It includes a schema migration. Plan and run a rollback drill on staging and tell me whether we are ready.
```

## What you get

- The rollback path per change type: code, database migration, config, infrastructure and data backfill.
- The irreversible components, each with a compensating action.
- A drill report: change, environment, method, time to roll back, PASS, FAIL or PARTIAL, what worked, what did not, and actions before the production deploy.
- One statement: production deploy is or is not ready, with the blocker.

In a bound engagement the report goes to `delivery.md` and irreversible parts to `risks.md`.

## It's working if

- The drill has a measured time and followed the written procedure with no shortcuts.
- Every irreversible component has a compensating action.
- A failed drill lists specific actions.

## Limits

- Drills run on staging or a test environment, never on production, and under the environment's authority.
- Staging time does not transfer directly to production scale.
- How long a degraded state is acceptable is the team's decision.

## Works with

- [what-breaks](what-breaks.md) to find what the rollback must cover.
- [ship](ship.md), which needs tested recovery at the release gate.
- [runbook](runbook.md) to document the procedure for operators.
