# earn-trust

Plans how to get the access your next task needs and how to work inside the customer's AI policy.

## Reach for it when

- The customer says "let's start small" and you have read-only access.
- Someone says "we don't trust AI-generated code".
- You made a mistake and need to report it and recover.

## Say this

```text
Garvey gave me read-only repo access and their security lead is unsure about AI-assisted code. I need staging access for the retry fix next week. Plan how I get there.
```

## What you get

- The next task, the minimum access it needs, the authorization source, the approver or unknown, and the next action.
- The AI policy status: prohibited, permitted with review, or grey area treated as prohibited, with who confirmed it and when.
- Actions that make progress visible: a small verified result, a status update draft, a supported risk flag.
- For a mistake: what to report, the fix, the prevention and a recovery checkpoint.

In a bound engagement these land in `trust-profile.md` and `decisions.md`.

## It's working if

- It requests only the access the next task needs.
- The AI policy line names a source and a date.
- A grey-area policy is treated as prohibited until someone with authority says otherwise.

## Limits

- A good relationship does not grant production authority. Permissions come from the customer's process.
- If AI use is prohibited, the model must not load their code. That work happens outside this workflow.
- It never collects secret values. It drafts updates; you send them.

## Works with

- [who-decides](who-decides.md) to find the approver.
- [brief](brief.md) where AI posture is first asked.
- [rescue](rescue.md) when trust is already slipping.
