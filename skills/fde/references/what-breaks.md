# what-breaks - Assess impact

**Enter when:** about to make a change on a system you don't fully understand, touching a high-churn module from `terrain.md`, modifying shared infrastructure (auth, database, messaging), or the FDE asks "what could go wrong?"

**Read first:** `terrain.md`, `decisions.md`, `context.md`, and the client policy that `fde resume` prints (for sacred systems).

## Method (you do this work)

**1. Trace the dependency chain.** For the file, module or system you are about to change, find who calls it, what it calls, what data flows through it, and what breaks if it returns something different, is slow or is down:

| Question | How to find it |
|----------|---------------|
| Who calls this? | `grep -rn "function_name\|module_name" --include="*.ts" --include="*.py" .` |
| Who does this call? | Read the imports and external calls in the module |
| What data flows through? | Trace inputs to outputs - especially user data and money |
| What breaks if this returns differently? | Check every caller's assumptions about the return value |
| What breaks if this is slow? | Timeouts, queues, user-facing latency |
| What breaks if this is down? | Circuit breakers? Fallbacks? Or cascade failure? |

**2. Classify the blast radius.** Use CONTAINED (only this module), ADJACENT (a few callers or one downstream system), SYSTEMIC (several systems, shared infrastructure or data integrity) or IRREVERSIBLE (no recovery without data loss or manual work).

```
CONTAINED  → Only the module you're changing is affected
             Rollback: revert the PR
             Example: changing a utility function with no external callers

ADJACENT   → 2-5 callers or one downstream system affected
             Rollback: revert the PR + verify downstream
             Example: changing an API response format used by the frontend

SYSTEMIC   → Multiple systems, shared infrastructure, or data integrity
             Rollback: may require data migration or coordinated rollback
             Example: changing the auth token format, modifying a shared database schema

IRREVERSIBLE → Cannot be rolled back without data loss or manual intervention
               Example: data migration, dropping a column, changing encryption keys
```

**3. The what-breaks declaration.** Before writing any code, state it explicitly in `decisions.md`:

```markdown
## Blast radius: <change name>
Classification: ADJACENT
Affected: payment-service, billing-dashboard, reconciliation-job
Data impact: none (read-only change to response format)
Safe because: no consumer parses the old date format - unproven, billing team to confirm
Rollback: revert PR; frontend falls back to previous format handler
Monitoring: error rate on /api/payments endpoint, billing dashboard load time
Time to detect: <5 minutes via error rate alert
```

**3b. Prove the fact the change depends on.** Most changes are called safe because of one fact, such as "nothing else reads this column". Write that fact in the declaration as `Safe because: <fact> - <proof>`. Prove it with the cheapest permitted check: run the real code path, query the actual consumers, or ask the owner of the other system. Record what you ran or who confirmed it. If you only read the code or reasoned about it, write `unproven` and carry it into `risks.md`.

**4. Match the checks to the blast radius.** Before merge, CONTAINED needs unit tests and a self-review; ADJACENT adds integration tests, a team review and monitoring; SYSTEMIC adds a staged rollout and an incident playbook; IRREVERSIBLE adds approval from the data or system owner, a tested restore or forward fix, and a go/no-go checkpoint.

| Blast radius | Required before merge |
|-------------|----------------------|
| CONTAINED | Unit tests + self-review |
| ADJACENT | Unit + integration tests + team review + monitoring plan |
| SYSTEMIC | Full test suite + team review + staged rollout + incident playbook |
| IRREVERSIBLE | All of the above + approval from the data or system owner + tested restore or forward fix + go/no-go checkpoint |

When you assess from supplied notes alone, mark the classification as your reading. Offer the checks in this table as your proposal; they are not facts about the customer's process.

**5. The invisible integration.** The most dangerous blast radius is the one you can't see in the code:

- A webhook endpoint that an external system calls - not in your repo's imports
- A cron job that reads the table you're modifying - runs at midnight, fails silently
- A reporting pipeline that depends on the exact column format
- A monitoring alert that triggers on a metric your change affects

**Ask the team:** "Is anything outside this repo reading from or writing to <the thing you're changing>?" The answer is almost always "yes, and here's one we forgot about."

**5b. Check the consequences of success.** When a change alters throughput, workload or decision-making, trace what happens if it works as intended. Does faster intake move the queue to another team, increase review or recovery work, or reward a local metric while the overall outcome worsens? Use known capacity and observed behavior; label missing evidence rather than inventing downstream harm. Name the affected owner and an end-to-end outcome signal alongside the local improvement. Carry a relevant check into the existing plan and ship pulse. Skip this expansion when the change has no material workflow effect.

**6. The 2am test.** For any SYSTEMIC or IRREVERSIBLE change, ask: "If this fails at 2am on Saturday, who gets woken up, what do they see, and what can they do?" If the answer is "they see nothing until Monday" - the monitoring plan needs work before the change ships.

## Artifact

**`decisions.md`** - the what-breaks declaration, filed before the change starts. Updated if the blast radius grew during implementation.

**`risks.md`** - new risks discovered during the trace (the invisible integrations, the midnight cron job).

**`terrain.md`** - update if the dependency trace revealed connections the map didn't know about.

## Checkpoint

Before merge: blast radius declared and still accurate, monitoring in place for the affected scope, rollback tested (not just planned). If the blast radius grew during implementation: re-classify, update the declaration, adjust the review/rollout requirements.

## Principles

- Declare the blast radius before writing code, not after.
- The invisible integration is always there. Ask the team.
- Match the process to the blast radius - contained gets speed, systemic gets ceremony.
- "We can always revert" is not a rollback plan. Test the rollback.
- If the 2am failure is invisible until Monday, the monitoring isn't ready.
