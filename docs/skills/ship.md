# ship

Takes a verified increment through a release gate and an authorized rollout, and returns a receipt.

## Reach for it when

- Northstar's retry fix passed review and QA on staging, and Dana asks "can it go out Thursday?"
- Dana must replay the acceptance check herself before she signs.
- The pilot worked for one depot and the sponsor wants all twelve next week.

## Say this

```text
Northstar export retry fix, commit a41c9e2. Review and QA receipts in delivery.md. Their pipeline does staged releases. Rollback drill ran 3 March. Dana accepts. Prepare Thursday's release and list what is missing.
```

## What you get

- The release contract: the outcome, the acceptance check, the target environment, the recovery path, and who accepts and who releases.
- A release gate. Each line says whether evidence exists: the candidate, access, acceptance, data and policy, recovery, operations, and AI where it applies.
- A rollout through the customer's pipeline, with a stop threshold set before it starts.
- A receipt with five separate claims: implemented, verified, deployed, measured and accepted.

In a bound engagement the receipt goes to `delivery.md`.

## It's working if

- The receipt names the exact revision and the target environment.
- Recovery cites a tested drill with its date, or the gate shows recovery as missing.
- Acceptance names a person and scope with a source, or reads pending.

## Limits

- It deploys only when your workflow authorizes that target. Otherwise it leaves a candidate and instructions.
- The `fde` CLI does not deploy.
- A missing critical item blocks the step that depends on it. It is not averaged into a score.

## Works with

- [rollback](rollback.md) for the recovery evidence.
- [review](review.md) and [qa](qa.md) for verification.
- [readout](readout.md) to report the result.
