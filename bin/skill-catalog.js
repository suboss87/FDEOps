// One public task catalog. Methods remain authored once in skills/fde/references/.
// inputMode distinguishes supplied-context tasks from operations that use engagement records.
// invocation: "human" when an FDE asks for the task by name or moment; "agent" when it is
// discipline the agent applies during other work (building, shipping, deciding).
// description: what the skill does (under 12 words), then "Use when" with field moments.
module.exports = [
  {
    "name": "brief",
    "method": "land",
    "group": "Start",
    "invocation": "human",
    "result": "A grounded brief with success criteria and open questions.",
    "description": "Interrogate a new customer brief into outcome, constraints and open questions. Use when you just got the brief, a kickoff or first meeting is coming, or an old or closed project is reopening. Do not repeat discovery already supplied.",
    "inputMode": "context"
  },
  {
    "name": "audit",
    "method": "audit",
    "group": "Start",
    "invocation": "human",
    "result": "An audit of inherited claims and takeover risks.",
    "description": "Verify inherited claims before you build on them. Use when the previous consultant left, you are joining mid-project, or you inherit a half-done system. Separate verified facts from inherited claims; never route straight to build.",
    "inputMode": "context"
  },
  {
    "name": "who-decides",
    "method": "who-decides",
    "group": "Start",
    "invocation": "agent",
    "result": "A stakeholder map with decision rights and unknowns.",
    "description": "Map who decides, who influences and who quietly blocks. Use when nobody can say who signs off, ownership is disputed, or a stakeholder changed or went quiet before a consequential decision.",
    "inputMode": "context"
  },
  {
    "name": "earn-trust",
    "method": "earn-trust",
    "group": "Start",
    "invocation": "agent",
    "result": "A plan for access, credibility and permitted AI use.",
    "description": "Plan how to earn access, credibility and permission to use AI. Use when you lack repo or environment access, the customer said \"let's start small\", or they said \"we don't trust AI-generated code\".",
    "inputMode": "context"
  },
  {
    "name": "discover",
    "method": "discover",
    "group": "Discover",
    "invocation": "human",
    "result": "A workflow diagnosis with baseline and evidence gaps.",
    "description": "Find the real problem behind the customer's request. Use when the first brief check leaves the cause unclear, the asked-for solution may miss the problem, or a change exposed an unmapped workflow, shadow process or unready data. Use before choosing a solution.",
    "inputMode": "context"
  },
  {
    "name": "test-assumptions",
    "method": "test-assumptions",
    "group": "Discover",
    "invocation": "agent",
    "result": "A ranked set of assumptions and ways to test them.",
    "description": "Find and test the assumptions a confident plan rests on. Use when the brief feels too neat, someone says \"we just need...\" about a complex system, or discovery contradicts what the codebase shows.",
    "inputMode": "context"
  },
  {
    "name": "score-use-cases",
    "method": "score-use-cases",
    "group": "Discover",
    "invocation": "human",
    "result": "A ranked use-case shortlist with evidence and trade-offs.",
    "description": "Rank competing use cases by value, feasibility and evidence. Use when the customer says \"we want to do everything\", someone asks what to do after an accepted result, or nobody has chosen which problem the engagement will solve. Not for ordering work already agreed (prioritize).",
    "inputMode": "context"
  },
  {
    "name": "build-or-not",
    "method": "build-or-not",
    "group": "Discover",
    "invocation": "human",
    "result": "A build, delay, redirect or backlog verdict for one AI idea.",
    "description": "Desk-check whether one workflow is worth an AI agent. Use when someone asks \"can we put an agent on this?\", a POC request names AI before the problem, or you suspect plain code or one model call would do. Not for build-versus-buy or other approach choices (options).",
    "inputMode": "context"
  },
  {
    "name": "poc",
    "method": "poc",
    "group": "Discover",
    "invocation": "human",
    "result": "A bounded experiment with evidence and a decision.",
    "description": "Run a bounded proof of concept that answers one killer question. Use when a direction needs validating before real build time, or someone asks for a spike or prototype. Not a full rollout.",
    "inputMode": "context"
  },
  {
    "name": "scope",
    "method": "hold-scope",
    "group": "Plan",
    "invocation": "human",
    "result": "A scope decision with trade-offs and ownership.",
    "description": "Decide a new ask against agreed scope, trade-offs and ownership. Use when you hear \"also can you...\", a stakeholder adds requirements without moving the timeline, or the ask no longer matches the agreed success criteria.",
    "inputMode": "context"
  },
  {
    "name": "options",
    "method": "three-options",
    "group": "Plan",
    "invocation": "human",
    "result": "Compared approaches and an evidence-backed recommendation.",
    "description": "Compare real approaches and recommend one with costs and evidence. Use when someone asks \"what should we do?\", the team is stuck between approaches, or a fork needs the sponsor's decision. Not for implementation.",
    "inputMode": "context"
  },
  {
    "name": "plan",
    "method": "plan",
    "group": "Plan",
    "invocation": "human",
    "result": "A sequenced delivery plan with owners and acceptance checks.",
    "description": "Sequence an understood outcome into verifiable delivery slices. Use when scope is clear and the work needs breaking down, the sponsor asks how long or how much, or the engagement is a move from one platform to another.",
    "inputMode": "context"
  },
  {
    "name": "business-case",
    "method": "business-case",
    "group": "Plan",
    "invocation": "human",
    "result": "An evidence-backed investment case with explicit assumptions.",
    "description": "Build an evidence-backed business case with explicit assumptions. Use when the sponsor needs justification for the next phase, you must defend budget or timeline, or a proof of concept produced a direction that needs funding.",
    "inputMode": "context"
  },
  {
    "name": "prioritize",
    "method": "pick-three",
    "group": "Plan",
    "invocation": "human",
    "result": "Three immediate priorities and explicit deferrals.",
    "description": "Pick at most three priorities now and defer the rest. Use when agreed or requested work exceeds capacity, twenty things are \"urgent\", the roadmap has more items than weeks, or competing teams want different things first.",
    "inputMode": "context"
  },
  {
    "name": "red-team",
    "method": "red-team",
    "group": "Plan",
    "invocation": "human",
    "result": "A critique of weak claims, failure modes and corrective actions.",
    "description": "Stress-test a plan, brief or claim before a high-stakes moment. Use when you say \"red-team this\", \"poke holes\" or \"what am I missing\", or before a sponsor meeting, handoff or go-live. Not for adversarial tests of an AI system (evaluate) or the impact of a code change (what-breaks).",
    "inputMode": "context"
  },
  {
    "name": "build",
    "method": "build",
    "group": "Build and verify",
    "invocation": "agent",
    "result": "An implemented change with verification evidence.",
    "description": "Implement a scoped change and prove it through real entry points. Use when agreed behavior needs building in the customer's checkout, the first module or increment starts, or their tests must cover the change. Not for broken behavior or incidents.",
    "inputMode": "context"
  },
  {
    "name": "integrate",
    "method": "integrate",
    "group": "Build and verify",
    "invocation": "agent",
    "result": "An integration with tested mapping and failure handling.",
    "description": "Build or change a customer-system integration and prove the boundary. Use when you connect a customer API, import or write back data, or an upstream service contract changes. Covers mapping, permissions, retries and reconciliation.",
    "inputMode": "context"
  },
  {
    "name": "debug",
    "method": "debug",
    "group": "Build and verify",
    "invocation": "agent",
    "result": "A diagnosed failure, repair and regression evidence.",
    "description": "Find and repair the cause of a failure or wrong output. Use when something just broke or regressed, a connector returns unexpected output, or a failure will not reproduce yet. Follow incident authority for live mitigation.",
    "inputMode": "context"
  },
  {
    "name": "review",
    "method": "review",
    "group": "Build and verify",
    "invocation": "human",
    "result": "Actionable findings tied to the intended outcome.",
    "description": "Review a diff against what was agreed and its operational risk. Use when a diff or pull request needs a verdict from reading the code, you ask \"is it safe?\" or \"does it match what we agreed?\", or the diff grew beyond its scope.",
    "inputMode": "context"
  },
  {
    "name": "evaluate",
    "method": "eval-pack",
    "group": "Build and verify",
    "invocation": "agent",
    "result": "Evaluation results, failure analysis and release evidence.",
    "description": "Test an AI workflow against representative cases and allowed actions. Use when a model, retrieval step or agent will act or judge for the customer, someone asks for a golden set or eval pack, or an AI release is about to expand. Tests do not grant release authority.",
    "inputMode": "context"
  },
  {
    "name": "qa",
    "method": "qa",
    "group": "Build and verify",
    "invocation": "agent",
    "result": "Customer-journey evidence and acceptance gaps.",
    "description": "Exercise the delivered customer journey through the real interface. Use when a feature or fix was just built, when the customer needs browser or API acceptance evidence, or when failure paths are still untested.",
    "inputMode": "context"
  },
  {
    "name": "what-breaks",
    "method": "what-breaks",
    "group": "Build and verify",
    "invocation": "agent",
    "result": "A blast-radius assessment and mitigation plan.",
    "description": "Map the blast radius of a change before you touch it. Use when you ask what a code, data or infrastructure change could break, the change touches shared infrastructure such as auth, database or messaging, or the module is unfamiliar or high-churn.",
    "inputMode": "context"
  },
  {
    "name": "rollback",
    "method": "rollback",
    "group": "Build and verify",
    "invocation": "agent",
    "result": "A rollback drill with recovery evidence and remaining gaps.",
    "description": "Rehearse the recovery path before a release depends on it. Use when someone says \"we can always revert\", a deploy is due within 48 hours, or a previous rollback failed or took too long. Follow the environment authority for any drill.",
    "inputMode": "context"
  },
  {
    "name": "ship",
    "method": "ship",
    "group": "Build and verify",
    "invocation": "human",
    "result": "A controlled release result with recovery and ownership.",
    "description": "Release a verified increment within authority, with recovery and an owner. Use when an increment is ready to deploy, you are going live or widening a rollout, or you need a pre-flight check.",
    "inputMode": "context"
  },
  {
    "name": "readout",
    "method": "readout",
    "group": "Report",
    "invocation": "human",
    "result": "A sponsor update separating promises, results and acceptance.",
    "description": "Write a sponsor update that separates promised, measured and accepted. Use when the weekly update is due, the sponsor asks \"where are we?\", or you need to send the sponsor something.",
    "inputMode": "context"
  },
  {
    "name": "demo-prep",
    "method": "demo-prep",
    "group": "Report",
    "invocation": "human",
    "result": "A demo narrative, rehearsal plan and failure fallback.",
    "description": "Prepare a demo around a proven outcome, with rehearsal and fallback. Use when a demo or show-and-tell is booked, or an exec walkthrough is coming.",
    "inputMode": "context"
  },
  {
    "name": "debrief",
    "method": "debrief",
    "group": "Report",
    "invocation": "human",
    "result": "A sourced meeting summary with decisions and next actions.",
    "description": "Turn meeting notes into sourced decisions, changes and next actions. Use when you just left a call, you paste raw notes, a transcript or \"they said...\", or workshop and interview notes need capturing. Review record updates before saving.",
    "inputMode": "context"
  },
  {
    "name": "board-memo",
    "method": "board-memo",
    "group": "Report",
    "invocation": "human",
    "result": "An executive memo separating evidence, risk and decisions.",
    "description": "Brief the board or executives on outcomes, risks and investment decisions. Use when the reader sits above the sponsor, such as the sponsor's boss, a steering committee or the board. Not for the weekly update (readout) or a funding case (business-case).",
    "inputMode": "context"
  },
  {
    "name": "rescue",
    "method": "rescue",
    "group": "Operate",
    "invocation": "human",
    "result": "A recovery plan and evidence of authorized mitigation.",
    "description": "Triage an outage, a trust slide or a wrong brief. Use when production is down, a stakeholder went quiet and confidence is slipping, or weeks into the build the brief proved wrong. Separate diagnosis from authorized production mitigation.",
    "inputMode": "context"
  },
  {
    "name": "dashboard",
    "method": "dashboard",
    "group": "Operate",
    "invocation": "human",
    "result": "A portfolio view of engagement status and attention needed.",
    "description": "Show status and needed attention across your customer records. Use when you run several customers and ask \"where am I across everything?\" or want the portfolio view. Needs existing permitted records; does not create missing client histories.",
    "inputMode": "records"
  },
  {
    "name": "switch-clients",
    "method": "switch-clients",
    "group": "Operate",
    "invocation": "human",
    "result": "A refreshed client binding and cross-client triage.",
    "description": "Switch customers without losing the next action or leaking context. Use when you juggle two or more customers, lose track while context-switching, or must decide which customer needs you next. Needs engagement records; one customer per write.",
    "inputMode": "records"
  },
  {
    "name": "runbook",
    "method": "runbook",
    "group": "Operate",
    "invocation": "human",
    "result": "An operating runbook with recovery steps and ownership.",
    "description": "Write an operating runbook from the delivered system and verified procedures. Use when operators need written steps to run, diagnose or restart a system, or a successor needs to diagnose and recover the system.",
    "inputMode": "context"
  },
  {
    "name": "handoff",
    "method": "close",
    "group": "Operate",
    "invocation": "human",
    "result": "An operating handoff with ownership and a support path.",
    "description": "Transfer a deployment's operation with owners and a tested support path. Use when you are wrapping up, rotating off the engagement, or making yourself replaceable. Not merely code delivery.",
    "inputMode": "context"
  },
  {
    "name": "feedback",
    "method": "encode-pattern",
    "group": "Operate",
    "invocation": "human",
    "result": "A reusable field lesson with evidence and privacy boundaries.",
    "description": "Turn a field lesson into a reusable pattern without customer details. Use when a technique worked and will apply again, you do the same thing on a second engagement, or closing surfaced a pattern worth keeping. Separate a hypothesis from a validated pattern. Not for user feedback or review comments.",
    "inputMode": "context"
  },
  {
    "name": "connect",
    "method": "connect",
    "group": "Operate",
    "invocation": "human",
    "result": "Source setup guidance and an honest capability check.",
    "description": "Connect or diagnose access to a notes, chat or document source. Use when you ask to connect Granola, Slack or Notion, ask \"what can you pull?\", or an expected source cannot be read. Needs no engagement record; credentials stay with the host.",
    "inputMode": "source"
  },
  {
    "name": "ingest",
    "method": "ingest",
    "group": "Operate",
    "invocation": "human",
    "result": "Sourced proposed updates, with confirmed record application when bound.",
    "description": "Pull external sources into sourced, reviewable engagement updates. Use when you say \"make sure this customer is up to date\", want today's meeting notes and the sponsor's last email pulled, or a transcript is too big to paste. Applying updates needs a bound record and confirmation.",
    "inputMode": "record-write"
  }
]
