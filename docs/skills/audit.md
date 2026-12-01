# audit

Checks what you inherited against evidence, so you know what works, what is only claimed and what not to touch blind.

## Reach for it when

- The previous consultant left and you take over next week.
- You join mid-project and the handoff document says "this works" with no test or metric behind it.
- You are about to change an odd workaround in code you did not write.

## Say this

```text
I'm taking over Kesterman's order sync from a contractor who left last week. Here are the handoff doc and the repo. What is verified and what is only claimed?
```

## What you get

An audit with five parts: works (with evidence), assumed and unverified, load-bearing parts not to touch blind, the highest risk right now, and the first three actions. For an unfamiliar workaround it reads the file's history and reports observed history, possible reason and what to verify now. In a bound engagement it also updates `terrain.md`, `reality.md` and `context.md`.

## It's working if

- Every "works" item cites a passing test, a production metric or a recent successful run.
- Claims with no evidence sit under "assumed", not under "works".
- It ends with a route: discover, plan or rescue. It never routes straight to build.

## Limits

- Commit authorship shows who committed. It is not proof of who owns the code now.
- A shallow clone or a rename can hide where a workaround came from. It says which history it could see.
- It does not fetch more history or open external links without permission.

## Works with

- [discover](discover.md) when the real problem is still unclear.
- [plan](plan.md) when the problem is clear and the brief holds.
- [rescue](rescue.md) when the inherited system is failing now.
