# ship

Takes a verified increment through a release gate and an authorized rollout, and returns a receipt.

## Reach for it when

- An increment is implemented, reviewed and ready to deploy.
- The customer's decision-maker needs to replay the acceptance check on staging.
- A pilot is about to widen to more users.
- Someone else will deploy and needs a release candidate with exact instructions.

## Say this

```text
Northstar's export retry fix is reviewed and passes on staging. Their pipeline has a staged release. Prepare the release and tell me what is missing before go-live.
```

## What you get

- The delivery contract: outcome, acceptance check, target environment, recovery and who may accept and release.
- A release gate across candidate, target and access, acceptance, data and policy, recovery, operations and AI where it applies.
- A rollout with advance and abort thresholds, through the customer's pipeline.
- A receipt that keeps implemented, verified, deployed, measured and accepted apart.

In a bound engagement the receipt goes to `delivery.md`.

## It's working if

- The receipt names the exact revision and the target environment.
- Recovery evidence is a tested drill, not a plan.
- Acceptance has a named source and scope, or reads pending.

## Limits

- It deploys only when your workflow authorizes that target. Otherwise it leaves a candidate, instructions and the open authorization.
- The `fde` CLI does not deploy. Release uses the customer's tools.
- A missing critical item blocks the step that depends on it. It is not averaged into a score.

## Works with

- [rollback](rollback.md) for the recovery evidence.
- [review](review.md) and [qa](qa.md) for verification.
- [readout](readout.md) to report the result.
