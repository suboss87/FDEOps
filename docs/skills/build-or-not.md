# build-or-not

Checks one AI idea before build time. It asks whether plain software would do the job, whether the customer can live with the errors, and whether the work pays at real volume. It ends with one verdict: build, delay, redirect or backlog.

## Reach for it when

- A sponsor asks "can we put an agent on this?".
- A POC request names AI before anyone has named the problem.
- A use case won the scoring and the team is about to commit build time.
- You suspect a rules engine or one model call would do the job.

## Say this

```text
Garvey wants an agent to code supplier invoices. Here are my discovery notes and their volumes. Should we build it?
```

## What you get

- The case in three lines: what starts it, what the worker has, and what a correct result looks like.
- A check against simpler tools: plain code, one model call, an ML model, a solver or a product they already own.
- Yes, partly, no or `unknown` for the shape of the work and for value, volume, error tolerance, layered checks and durability, each with its evidence.
- The errors that must never reach the output, and the check outside the model that stops each one.
- One verdict, the finding that drove it, and the unknown that could reverse it.

In a bound engagement the verdict goes to `reality.md`.

## It's working if

- It names a simpler tool when one fits, even when the customer wants an agent.
- Volume and value come with their arithmetic, or read `unknown`.
- A must-never error without a check outside the model blocks build.
- It asks only what your notes leave open, one question at a time.

## Limits

- It checks one idea. Use [score-use-cases](score-use-cases.md) to rank several.
- The verdict is a recommendation. The customer owner decides whether build time is spent.
- It does not test the agent. That is [evaluate](evaluate.md).

## Works with

- [discover](discover.md) for the workflow evidence behind the check.
- [scope](scope.md) to turn the must-never errors into acceptance criteria.
- [evaluate](evaluate.md) to test against the real cases it found.
