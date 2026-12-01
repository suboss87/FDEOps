# discover

Traces how the work is done today to find the problem behind the request, with a baseline and the evidence still missing.

## Reach for it when

- The customer asks for a solution ("build us an assistant") and you doubt it fixes the delay they feel.
- Your notes from a site visit hold timings and workarounds but no clear cause.
- Two teams describe different problems.

## Say this

```text
Northstar wants an assistant to draft dispatcher replies. My notes say drafting takes four minutes but requests wait a day for assignment. Trace this and tell me what to check next.
```

## What you get

- A decision frame: situation, complication, question and possible outcomes.
- A step-by-step trace: who does each step, in which system, work time against wait time, and what happens on exceptions.
- A working explanation with plausible alternatives.
- The data and dependencies the proposed work needs, when relevant.
- The next check that would change the decision.

From notes alone you get a short draft. In a bound engagement it proposes updates to `reality.md`, `terrain.md` and `assumptions.md`.

## It's working if

- Measured timings and estimates are labelled apart. A team lead's recollection is not a baseline.
- The first proposed step names one measure, its current value and who owns the check, or says unknown.
- If no system was inspected, it reports no code findings.

## Limits

- A new reading of the problem is provisional. It is not agreed scope.
- It inspects code only when access is authorized.
- Confirmation comes from the responsible person. Silence does not count.

## Works with

- [brief](brief.md) for the hypothesis this tests.
- [test-assumptions](test-assumptions.md) when findings contradict the brief.
- [score-use-cases](score-use-cases.md) when discovery finds several candidate problems.
