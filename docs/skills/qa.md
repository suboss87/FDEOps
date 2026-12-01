# qa

Exercises the changed customer journey through the real interface and checks the state it leaves behind.

## Reach for it when

- A UI, API or multi-step change is implemented and needs a behavioral check.
- The screen says "Import complete" and the records are not there.
- A delivery checkpoint is coming and you need evidence of the journey.

## Say this

```text
On Northstar staging, run the import journey as an operator: upload, retry a failed row, refresh. Check that the records exist downstream.
```

## What you get

A verification receipt:

- The journeys checked, with roles, revision and environment.
- Observed results, including persisted or downstream state.
- Defects with reproduction steps, expected and actual results, evidence and impact.
- The roles, devices, environments and data conditions that remain untested.

When `@fde` coordinates the work, the evidence is appended to the existing delivery record.

## It's working if

- It checks persisted or downstream state. A success message alone is not accepted.
- It includes negative or boundary cases relevant to the change.
- For a UI change it uses a real browser and reports console and network evidence.

## Limits

- A browser smoke test does not establish load capacity, security assurance, accessibility conformance, deployment or customer acceptance.
- It uses synthetic or sanitized fixtures. It does not borrow production data without permission.
- It does not weaken an acceptance check to make a run pass.

## Works with

- [build](build.md), whose slice it exercises.
- [debug](debug.md) to repair a defect it finds.
- [ship](ship.md), which uses the receipt at the release gate.
