# debug

Finds the cause of a failure, repairs it at the right layer and shows that the original journey now works.

## Reach for it when

- A regression appears after a release.
- A failure is intermittent and you cannot reproduce it yet.
- A connector returns wrong or duplicate results.
- The customer reports output that looks right and is not.

## Say this

```text
Northstar's imports sometimes duplicate orders. I can't reproduce it on staging. Here are two traces. Find the cause.
```

## What you get

- Expected against observed behavior, with the trigger, revision and environment.
- A short hypothesis list, each with a predicted observation and a check that separates it from the others.
- The repair and a regression check, with failure before and success after where practical.
- A count of other places with the same hazard, and which were fixed.
- One line: `Recurrence: down` or `Recurrence: unchanged`, with the mechanism.

## It's working if

- A hypothesis is not called a finding without evidence that separates it from the alternatives.
- It says when the before-state could not be checked.
- A fix that only silences an alert is reported as `unchanged`.

## Limits

- In a live incident, containment follows your incident authority first. Investigation does not authorize production writes.
- A symptom that disappears without evidence is a mitigation, not a demonstrated root cause.
- After two failed repair cycles it reassesses the approach.

## Works with

- [rescue](rescue.md) when production is down now.
- [qa](qa.md) to rerun the failed journey.
- [review](review.md) for a substantial or risky fix.
