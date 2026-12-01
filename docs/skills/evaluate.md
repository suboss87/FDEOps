# evaluate

Tests an AI workflow against representative cases and its permitted actions, and returns a scoped SHIP or NO-SHIP verdict.

## Reach for it when

- A model, retrieval pipeline or agent is about to act for the customer.
- A prompt, model or retrieval change needs evidence before release.
- A production failure should become a test case before its fix ships.

## Say this

```text
Kesterman's triage agent may tag and route tickets but must not close them. We have 60 tickets labelled by their support lead. Evaluate it before the pilot.
```

## What you get

- The evaluated surface: inputs, outputs, downstream actions and the allowed action boundary with its source.
- The cases with provenance, in a golden set and a regression set.
- The pass rule, agreed before the run.
- The run record: model version, prompts, application revision, environment and date.
- Totals, results per segment, critical failures and control checks.
- A dated verdict with the smallest corrective step if it is NO-SHIP.

In a coordinated engagement the report is kept in `evals.md`.

## It's working if

- The pass rule was written before the run.
- The report names the model version, the configuration and the run date.
- Critical failures are counted on their own. SHIP requires zero.

## Limits

- SHIP is technical evidence for the stated scope. It is not permission to deploy.
- No case count proves safety. Targeted or synthetic cases do not estimate production failure rates.
- A model-only run does not prove that the agent's tool boundary holds.

## Works with

- [poc](poc.md) for an early check on an AI direction.
- [ship](ship.md), which needs a current verdict for AI paths.
- [review](review.md) when the change alters AI behavior.
