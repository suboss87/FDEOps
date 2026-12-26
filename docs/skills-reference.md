# FDEOps skills

**36 task skills + one coordinator, `fde` = 37 installable skills.**

Every task below can be installed and used directly. Ask `fde` to select the relevant skills when working across a customer project. The groups help you find a task; they are not required phases.

**Invoked by** says who usually starts the task. *You* means you ask for it by name or by the moment, such as a debrief after a call. *Agent* means a discipline the agent applies while doing other work, such as checking what breaks before a change; you can still ask for it directly.

Install a task with `npx skills add suboss87/fdeops --skill <name>`, replacing `<name>` with its catalog name. See [installation](install.md#individual-skills-and-the-full-pack) for the full pack and host-specific invocation.

Each skill has a short [guide](skills/README.md): when to reach for it, an example prompt, what you get and where it stops. The coordinator has one too: [fde](skills/fde.md).

Customer records live at `~/fde-engagements/<customer>/.fde/`. A skill provides instructions, not customer credentials or infrastructure. Drafting from supplied notes does not need a customer record. Viewing records does; staging or saving requires the intended customer and applicable confirmation.

## Start

| Skill | Use it when | Invoked by | Result | Input needed |
|---|---|---|---|---|
| [brief](../skills/brief/SKILL.md) · [guide](skills/brief.md) | Interrogate a new customer brief into outcome, constraints and open questions. Use when you just got the brief, a kickoff or first meeting is coming, or an old or closed project is reopening. Do not repeat discovery already supplied. | You | A grounded brief with success criteria and open questions. | Supplied notes, code or evidence |
| [audit](../skills/audit/SKILL.md) · [guide](skills/audit.md) | Verify inherited claims before you build on them. Use when the previous consultant left, you are joining mid-project, or you inherit a half-done system. Separate verified facts from inherited claims; never route straight to build. | You | An audit of inherited claims and takeover risks. | Supplied notes, code or evidence |
| [who-decides](../skills/who-decides/SKILL.md) · [guide](skills/who-decides.md) | Map who decides, who influences and who quietly blocks. Use when nobody can say who signs off, ownership is disputed, or a stakeholder changed or went quiet before a consequential decision. | Agent, during other work | A stakeholder map with decision rights and unknowns. | Supplied notes, code or evidence |
| [earn-trust](../skills/earn-trust/SKILL.md) · [guide](skills/earn-trust.md) | Plan how to earn access, credibility and permission to use AI. Use when you lack repo or environment access, the customer said "let's start small", or they said "we don't trust AI-generated code". | Agent, during other work | A plan for access, credibility and permitted AI use. | Supplied notes, code or evidence |

## Discover

| Skill | Use it when | Invoked by | Result | Input needed |
|---|---|---|---|---|
| [discover](../skills/discover/SKILL.md) · [guide](skills/discover.md) | Find the real problem behind the customer's request. Use when the brief feels wrong or unclear, the asked-for solution may miss the problem, or a change exposed an unmapped workflow, shadow process or unready data. Use before choosing a solution. | You | A workflow diagnosis with baseline and evidence gaps. | Supplied notes, code or evidence |
| [test-assumptions](../skills/test-assumptions/SKILL.md) · [guide](skills/test-assumptions.md) | Find and test the assumptions a confident plan rests on. Use when the brief feels too neat, someone says "we just need..." about a complex system, or discovery contradicts what the codebase shows. | Agent, during other work | A ranked set of assumptions and ways to test them. | Supplied notes, code or evidence |
| [score-use-cases](../skills/score-use-cases/SKILL.md) · [guide](skills/score-use-cases.md) | Rank competing use cases by value, feasibility and evidence. Use when the customer says "we want to do everything", several problems compete for one team, someone asks what to do after an accepted result, or you must recommend which problem to solve first. | You | A ranked use-case shortlist with evidence and trade-offs. | Supplied notes, code or evidence |
| [build-or-not](../skills/build-or-not/SKILL.md) · [guide](skills/build-or-not.md) | Desk-check whether one workflow is worth an AI agent. Use when someone asks "can we put an agent on this?", a POC request names AI before the problem, or you suspect plain code or one model call would do. | You | A build, delay, redirect or backlog verdict for one AI idea. | Supplied notes, code or evidence |
| [poc](../skills/poc/SKILL.md) · [guide](skills/poc.md) | Run a bounded proof of concept that answers one killer question. Use when a direction needs validating before real build time, someone asks for a spike or prototype, or you must pick between use cases. Not a full rollout. | You | A bounded experiment with evidence and a decision. | Supplied notes, code or evidence |

## Plan

| Skill | Use it when | Invoked by | Result | Input needed |
|---|---|---|---|---|
| [scope](../skills/scope/SKILL.md) · [guide](skills/scope.md) | Decide a new ask against agreed scope, trade-offs and ownership. Use when you hear "also can you...", a stakeholder adds requirements without moving the timeline, or the ask no longer matches the agreed success criteria. | You | A scope decision with trade-offs and ownership. | Supplied notes, code or evidence |
| [options](../skills/options/SKILL.md) · [guide](skills/options.md) | Compare real approaches and recommend one with costs and evidence. Use when someone asks "what should we do?", the team is stuck between approaches, or a fork needs the sponsor's decision. Not for implementation. | You | Compared approaches and an evidence-backed recommendation. | Supplied notes, code or evidence |
| [plan](../skills/plan/SKILL.md) · [guide](skills/plan.md) | Sequence an understood outcome into verifiable delivery slices. Use when scope is clear and the work needs breaking down, the sponsor asks how long or how much, or the engagement is a move from one platform to another. | You | A sequenced delivery plan with owners and acceptance checks. | Supplied notes, code or evidence |
| [business-case](../skills/business-case/SKILL.md) · [guide](skills/business-case.md) | Build an evidence-backed business case with explicit assumptions. Use when the sponsor needs justification for the next phase, you must defend budget or timeline, or a proof of concept produced a direction that needs funding. | You | An evidence-backed investment case with explicit assumptions. | Supplied notes, code or evidence |
| [prioritize](../skills/prioritize/SKILL.md) · [guide](skills/prioritize.md) | Pick at most three priorities now and defer the rest. Use when twenty things are "urgent", the roadmap has more items than weeks, or competing teams want different things first. | You | Three immediate priorities and explicit deferrals. | Supplied notes, code or evidence |
| [red-team](../skills/red-team/SKILL.md) · [guide](skills/red-team.md) | Stress-test a plan, brief or claim before a high-stakes moment. Use when you say "red-team this", "poke holes" or "what am I missing", or before a sponsor meeting, handoff or go-live. | You | A critique of weak claims, failure modes and corrective actions. | Supplied notes, code or evidence |

## Build and verify

| Skill | Use it when | Invoked by | Result | Input needed |
|---|---|---|---|---|
| [build](../skills/build/SKILL.md) · [guide](skills/build.md) | Implement a scoped change and prove it through real entry points. Use when agreed behavior needs building in the customer's checkout, the first module or increment starts, or their tests must cover the change. Not for broken behavior or incidents. | Agent, during other work | An implemented change with verification evidence. | Supplied notes, code or evidence |
| [integrate](../skills/integrate/SKILL.md) · [guide](skills/integrate.md) | Build or change a customer-system integration and prove the boundary. Use when you connect a customer API, import or write back data, or an upstream service contract changes. Covers mapping, permissions, retries and reconciliation. | Agent, during other work | An integration with tested mapping and failure handling. | Supplied notes, code or evidence |
| [debug](../skills/debug/SKILL.md) · [guide](skills/debug.md) | Find and repair the cause of a failure or wrong output. Use when something just broke or regressed, a connector returns unexpected output, or a failure will not reproduce yet. Follow incident authority for live mitigation. | Agent, during other work | A diagnosed failure, repair and regression evidence. | Supplied notes, code or evidence |
| [review](../skills/review/SKILL.md) · [guide](skills/review.md) | Review a diff against what was agreed and its operational risk. Use when a pull request needs review, you ask "is it safe?" or "does it match what we agreed?", or the diff grew beyond its scope. | You | Actionable findings tied to the intended outcome. | Supplied notes, code or evidence |
| [evaluate](../skills/evaluate/SKILL.md) · [guide](skills/evaluate.md) | Test an AI workflow against representative cases and allowed actions. Use when a model, retrieval step or agent will act or judge for the customer, someone asks for a golden set or eval pack, or an AI release is about to expand. Tests do not grant release authority. | Agent, during other work | Evaluation results, failure analysis and release evidence. | Supplied notes, code or evidence |
| [qa](../skills/qa/SKILL.md) · [guide](skills/qa.md) | Exercise the delivered customer journey through the real interface. Use when a feature or fix was just built, when the customer needs browser or API acceptance evidence, or when failure paths are still untested. | Agent, during other work | Customer-journey evidence and acceptance gaps. | Supplied notes, code or evidence |
| [what-breaks](../skills/what-breaks/SKILL.md) · [guide](skills/what-breaks.md) | Map the blast radius of a change before you touch it. Use when you ask "what could go wrong?", the change touches shared infrastructure such as auth, database or messaging, or the module is unfamiliar or high-churn. | Agent, during other work | A blast-radius assessment and mitigation plan. | Supplied notes, code or evidence |
| [rollback](../skills/rollback/SKILL.md) · [guide](skills/rollback.md) | Rehearse the recovery path before a release depends on it. Use when someone says "we can always revert", a deploy is due within 48 hours, or a previous rollback failed or took too long. Follow the environment authority for any drill. | Agent, during other work | A rollback drill with recovery evidence and remaining gaps. | Supplied notes, code or evidence |
| [ship](../skills/ship/SKILL.md) · [guide](skills/ship.md) | Release a verified increment within authority, with recovery and an owner. Use when an increment is ready to deploy, you are going live or widening a rollout, or you need a pre-flight check. | You | A controlled release result with recovery and ownership. | Supplied notes, code or evidence |

## Report

| Skill | Use it when | Invoked by | Result | Input needed |
|---|---|---|---|---|
| [readout](../skills/readout/SKILL.md) · [guide](skills/readout.md) | Write a sponsor update that separates promised, measured and accepted. Use when the weekly update is due, an exec asks "where are we?", or you need to send the sponsor something. | You | A sponsor update separating promises, results and acceptance. | Supplied notes, code or evidence |
| [demo-prep](../skills/demo-prep/SKILL.md) · [guide](skills/demo-prep.md) | Prepare a demo around a proven outcome, with rehearsal and fallback. Use when a demo or show-and-tell is booked, or an exec walkthrough is coming. | You | A demo narrative, rehearsal plan and failure fallback. | Supplied notes, code or evidence |
| [debrief](../skills/debrief/SKILL.md) · [guide](skills/debrief.md) | Turn meeting notes into sourced decisions, changes and next actions. Use when you just left a call, you paste raw notes, a transcript or "they said...", or workshop and interview notes need capturing. Review record updates before saving. | You | A sourced meeting summary with decisions and next actions. | Supplied notes, code or evidence |
| [board-memo](../skills/board-memo/SKILL.md) · [guide](skills/board-memo.md) | Brief the board or executives on outcomes, risks and investment decisions. Use when the sponsor's boss needs a summary, a board update mentions the engagement, or you must justify continued investment. | You | An executive memo separating evidence, risk and decisions. | Supplied notes, code or evidence |

## Operate

| Skill | Use it when | Invoked by | Result | Input needed |
|---|---|---|---|---|
| [rescue](../skills/rescue/SKILL.md) · [guide](skills/rescue.md) | Triage an outage, a trust slide or a wrong brief. Use when production is down, a stakeholder went quiet and confidence is slipping, or weeks into the build the brief proved wrong. Separate diagnosis from authorized production mitigation. | You | A recovery plan and evidence of authorized mitigation. | Supplied notes, code or evidence |
| [dashboard](../skills/dashboard/SKILL.md) · [guide](skills/dashboard.md) | Show status and needed attention across your customer records. Use when you run several customers and ask "where am I across everything?" or want the portfolio view. Needs existing permitted records; does not create missing client histories. | You | A portfolio view of engagement status and attention needed. | Existing customer records + CLI |
| [switch-clients](../skills/switch-clients/SKILL.md) · [guide](skills/switch-clients.md) | Switch customers without losing the next action or leaking context. Use when you juggle two or more customers, lose track while context-switching, or must decide which customer needs you next. Needs engagement records; one customer per write. | You | A refreshed client binding and cross-client triage. | Existing customer records + CLI |
| [runbook](../skills/runbook/SKILL.md) · [guide](skills/runbook.md) | Write an operating runbook from the delivered system and verified procedures. Use when the engagement is ending, the customer team must operate without you, or a successor needs to diagnose and recover the system. | You | An operating runbook with recovery steps and ownership. | Supplied notes, code or evidence |
| [handoff](../skills/handoff/SKILL.md) · [guide](skills/handoff.md) | Transfer a deployment's operation with owners and a tested support path. Use when you are wrapping up, rotating off the engagement, or making yourself replaceable. Not merely code delivery. | You | An operating handoff with ownership and a support path. | Supplied notes, code or evidence |
| [feedback](../skills/feedback/SKILL.md) · [guide](skills/feedback.md) | Turn a field lesson into a reusable pattern without customer details. Use when a technique worked and will apply again, you do the same thing on a second engagement, or closing surfaced a pattern worth keeping. Separate a hypothesis from a validated pattern. | You | A reusable field lesson with evidence and privacy boundaries. | Supplied notes, code or evidence |
| [connect](../skills/connect/SKILL.md) · [guide](skills/connect.md) | Connect or diagnose access to a notes, chat or document source. Use when you ask to connect Granola, Slack or Notion, ask "what can you pull?", or an expected source cannot be read. Needs no engagement record; credentials stay with the host. | You | Source setup guidance and an honest capability check. | Host source tools or setup documentation |
| [ingest](../skills/ingest/SKILL.md) · [guide](skills/ingest.md) | Pull external sources into sourced, reviewable engagement updates. Use when you say "make sure this customer is up to date", want today's meeting notes and the sponsor's last email pulled, or a transcript is too big to paste. Applying updates needs a bound record and confirmation. | You | Sourced proposed updates, with confirmed record application when bound. | Notes or source tools; selected record for staging/saving |

## Domain guidance

The skills can apply supporting guidance for AI systems, financial services, healthcare, government work and customer-facing artifacts when relevant. These references are included instructions, not additional installable skills or a substitute for the responsible specialists.

[Starting examples](skills.md) · [Customer records](schema.md) · [Verification and limits](verification.md)
