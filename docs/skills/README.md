# Skill guides

One short page per skill. Each page says what the skill does, when to reach for it, what to say, what you get back, how to tell it is working and where it stops.

The [skill reference](../skills-reference.md) is the full catalog with install commands and required inputs. The groups below match it; they help you find a task and are not required phases. All examples use fictional customers.

## Coordinator

| Skill | What it does |
|---|---|
| [fde](fde.md) | Keeps the engagement record for a customer and picks the task skill that fits, so you describe the work in plain words. |

## Start

| Skill | What it does |
|---|---|
| [brief](brief.md) | Turns a new customer brief into a stated outcome, draft success criteria and the questions you still need answered. |
| [audit](audit.md) | Checks what you inherited against evidence, so you know what works, what is only claimed and what not to touch blind. |
| [who-decides](who-decides.md) | Maps who can decide what, from evidence, and marks each right as confirmed, proposed, disputed or unknown. |
| [earn-trust](earn-trust.md) | Plans how to get the access your next task needs and how to work inside the customer's AI policy. |

## Discover

| Skill | What it does |
|---|---|
| [discover](discover.md) | Traces how the work is done today to find the problem behind the request, with a baseline and the evidence still missing. |
| [test-assumptions](test-assumptions.md) | Pulls the unproven claims out of a brief, ranks them by what breaks if they are wrong and gives each critical one a test. |
| [score-use-cases](score-use-cases.md) | Ranks competing use cases on value, urgency, feasibility, data readiness and sponsor alignment, and lists blocked ones separately. |
| [build-or-not](build-or-not.md) | Checks one AI idea before build time: whether plain software would do, whether the customer can live with its errors, and whether it pays. Ends with build, delay, redirect or backlog. |
| [poc](poc.md) | Runs a small, time-boxed experiment against the one belief that kills the project if it is wrong, with pass and fail written first. |

## Plan

| Skill | What it does |
|---|---|
| [scope](scope.md) | Checks an "also can you" request against what was agreed and recommends what to do with it, with the trade-off. |
| [options](options.md) | Compares materially different approaches to one decision in the same structure and recommends one, with the evidence that would change it. |
| [plan](plan.md) | Sequences an understood outcome into slices that each have an owner, an acceptance check and a stop condition. |
| [business-case](business-case.md) | Builds a one-page investment case with visible arithmetic, starting from what the problem costs today. |
| [prioritize](prioritize.md) | Sorts a long list of "urgent" initiatives into at most three for now, with explicit deferrals. |
| [red-team](red-team.md) | Attacks your plan or position the way a skeptical senior would, with the top three challenges ranked, before the meeting does. |

## Build and verify

| Skill | What it does |
|---|---|
| [build](build.md) | Implements one complete slice of agreed behavior through the real entry point and shows evidence that it works. |
| [integrate](integrate.md) | Builds or changes a connection to a customer system and proves that a real input crosses the boundary to the agreed downstream result. |
| [debug](debug.md) | Finds the cause of a failure, repairs it at the right layer and shows that the original journey now works. |
| [review](review.md) | Reviews a diff against what was agreed and reports findings, each with a location, a trigger and an impact. |
| [evaluate](evaluate.md) | Tests an AI workflow against representative cases and its permitted actions, and returns a scoped SHIP or NO-SHIP verdict. |
| [qa](qa.md) | Exercises the changed customer journey through the real interface and checks the state it leaves behind. |
| [what-breaks](what-breaks.md) | Maps what a change could damage before you make it, and classifies the blast radius. |
| [rollback](rollback.md) | Rehearses the recovery path for a planned release on staging and reports how long it took and what failed. |
| [ship](ship.md) | Takes a verified increment through a release gate and an authorized rollout, and returns a receipt. |

## Report

| Skill | What it does |
|---|---|
| [readout](readout.md) | Drafts a one-page sponsor update that separates what was promised, what was measured and what the customer accepted. |
| [demo-prep](demo-prep.md) | Plans a customer demo around one outcome and one number, with a fallback for every live part. |
| [debrief](debrief.md) | Turns raw meeting notes into sourced decisions, requests, actions and open questions, and saves them only after you confirm. |
| [board-memo](board-memo.md) | Drafts an executive summary of the engagement, conclusion first, in the length the occasion needs. |

## Operate

| Skill | What it does |
|---|---|
| [rescue](rescue.md) | Triages an outage, a stakeholder gone quiet, a wrong brief found mid-build or a change of direction. |
| [dashboard](dashboard.md) | Shows status across your saved customer records and says which engagement needs you first. |
| [switch-clients](switch-clients.md) | Moves you from one customer's record to another's without losing the next action or mixing their information. |
| [runbook](runbook.md) | Writes an operating guide for the person who handles the failure, built from verified procedures. |
| [handoff](handoff.md) | Transfers operation of a deployment to the customer team, with evidence of what they can do and what is untested. |
| [feedback](feedback.md) | Turns a field lesson into a reusable pattern with its evidence and limits, without exposing the customer. |
| [connect](connect.md) | Sets up or diagnoses read access to a notes, chat or document source, using the tools your agent host already has. |
| [ingest](ingest.md) | Pulls the source material you ask for, stages it and proposes sourced record updates that apply only after you confirm. |

Every page uses the same seven headings in the same order; `node bin/check.js` verifies that each skill has one. Each page follows the skill's `SKILL.md` and the method it loads under `skills/fde/references/`. If a page and the method disagree, the method is correct; please open an issue.
