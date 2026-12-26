# FDEOps

Skills for forward deployed engineers, solutions engineers and consultants: people who deliver AI and software inside a customer's company.

Each skill does one task from a customer engagement and returns something you can use, such as a one-page brief, a stakeholder map, a release plan, a sponsor update or a handover. Ask in your own words, or name a skill. Start with the task you have now; there is no fixed order.

## Try it

- "Here is the customer's brief. What must I ask before I agree to it?"
- "Turn these meeting notes into decisions, open questions and next actions."
- "Plan the smallest first release, with the checks that show it works."
- "Write the weekly update for the sponsor. Separate what we promised, measured and got accepted."

If you are not sure which skill fits, describe the situation to `fde`. It selects one.

## What this plugin contains

This edition has 32 task skills and the `fde` coordinator. All of it is readable text.

- It has no hooks, scripts, command line tool or MCP server.
- It makes no network calls of its own and collects no data.
- It does not save a customer record. Skills return drafts, and you decide where to keep them.

Claude processes what you give it under your own Claude plan and settings. Use only customer information that the customer approved for that. Skills ask before work that needs approval, such as a release or an external message.

A separate open-source edition keeps a customer record on your own machine across sessions. See the [documentation](https://www.fdeops.io/docs).

## Skills

### Start

| Skill | You get |
|---|---|
| `brief` | A grounded brief with success criteria and open questions. |
| `audit` | An audit of inherited claims and takeover risks. |
| `who-decides` | A stakeholder map with decision rights and unknowns. |
| `earn-trust` | A plan for access, credibility and permitted AI use. |

### Discover

| Skill | You get |
|---|---|
| `discover` | A workflow diagnosis with baseline and evidence gaps. |
| `test-assumptions` | A ranked set of assumptions and ways to test them. |
| `score-use-cases` | A ranked use-case shortlist with evidence and trade-offs. |
| `build-or-not` | A build, delay, redirect or backlog verdict for one AI idea. |
| `poc` | A bounded experiment with evidence and a decision. |

### Plan

| Skill | You get |
|---|---|
| `scope` | A scope decision with trade-offs and ownership. |
| `options` | Compared approaches and an evidence-backed recommendation. |
| `plan` | A sequenced delivery plan with owners and acceptance checks. |
| `business-case` | An evidence-backed investment case with explicit assumptions. |
| `prioritize` | Three immediate priorities and explicit deferrals. |
| `red-team` | A critique of weak claims, failure modes and corrective actions. |

### Build and verify

| Skill | You get |
|---|---|
| `build` | An implemented change with verification evidence. |
| `integrate` | An integration with tested mapping and failure handling. |
| `debug` | A diagnosed failure, repair and regression evidence. |
| `review` | Actionable findings tied to the intended outcome. |
| `evaluate` | Evaluation results, failure analysis and release evidence. |
| `qa` | Customer-journey evidence and acceptance gaps. |
| `what-breaks` | A blast-radius assessment and mitigation plan. |
| `rollback` | A rollback drill with recovery evidence and remaining gaps. |
| `ship` | A controlled release result with recovery and ownership. |

### Report

| Skill | You get |
|---|---|
| `readout` | A sponsor update separating promises, results and acceptance. |
| `demo-prep` | A demo narrative, rehearsal plan and failure fallback. |
| `debrief` | A sourced meeting summary with decisions and next actions. |
| `board-memo` | An executive memo separating evidence, risk and decisions. |

### Operate

| Skill | You get |
|---|---|
| `rescue` | A recovery plan and evidence of authorized mitigation. |
| `runbook` | An operating runbook with recovery steps and ownership. |
| `handoff` | An operating handoff with ownership and a support path. |
| `feedback` | A reusable field lesson with evidence and privacy boundaries. |

## Support

Report a problem in [GitHub issues](https://github.com/suboss87/FDEOps/issues). Read the [privacy notes](https://github.com/suboss87/FDEOps/blob/Main/PRIVACY.md) and the [terms](https://github.com/suboss87/FDEOps/blob/Main/TERMS.md).

MIT License. Made by [Subash Natarajan](https://github.com/suboss87).
