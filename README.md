# FDEOps

**Skills for forward deployed engineers, used through your AI coding agent.**

[![CI](https://github.com/suboss87/fdeops/actions/workflows/validate.yml/badge.svg?branch=Main)](https://github.com/suboss87/fdeops/actions/workflows/validate.yml)
[![npm version](https://img.shields.io/npm/v/fdeops?logo=npm)](https://www.npmjs.com/package/fdeops)
[![npm downloads](https://img.shields.io/npm/dm/fdeops?logo=npm)](https://www.npmjs.com/package/fdeops)
[![License](https://img.shields.io/github/license/suboss87/fdeops)](LICENSE)
![Focus: Forward deployed engineering](https://img.shields.io/badge/focus-forward%20deployed%20engineering-0f766e?style=flat-square)
[![ChatGPT plugin](https://img.shields.io/badge/ChatGPT-plugin%20directory-10a37f?style=flat-square)](https://chatgpt.com/plugins/plugins_6ac4838a709881919801a69dca04553d)

<a href="https://www.fdeops.io/#film"><img src="media/fdeops-film.jpg" width="100%" alt="Play the FDEOps film: one fictional forward deployed engineering engagement at a bank, from kickoff to handoff"></a>

<a name="why-use-it"></a>

Your AI coding agent will build what the customer asked for. These skills make it check what the customer needs, who accepts the result, and against which number.

They come from my own field work. Use one skill for one task, or let `fde` coordinate a whole customer project and keep its record between sessions.

[Get started](#quick-start) · [Where it helps](#where-customer-work-goes-wrong) · [Choose a skill](#task-skills) · [Data boundaries](#your-records-your-control) · [Docs](docs/README.md) · [Discussions](https://github.com/suboss87/fdeops/discussions) · [Send a field report](https://github.com/suboss87/fdeops/issues/new?template=field_report.yml)

## Quick start

Install in the terminal where your AI coding agent runs, then select your agent:

```bash
npx skills add suboss87/fdeops --skill fde
```

The installer asks for your agents, the scope and the method. Choose **Global**: the default, **Project**, writes the skill files into the current folder, which can be the customer's repository. It then shows third-party security checks and asks you to confirm, with **No** preselected. Read the findings, then select **Yes** to install; Enter alone cancels. [Install without prompts](docs/install.md#install-without-prompts).

Select `fde` in your agent, or use `@fde` where supported:

```text
@fde this is client01. Their support team reads incoming requests,
checks internal documents, then assigns each request to another team.
Help me prepare for the first meeting. Here is the brief: ...
```

The coordinator selects the relevant method as the work changes. Customer context guides the plan, code changes and verification; the record carries it between sessions. You do not need to learn CLI commands.

**No customer yet?** `npx fdeops demo` turns fictional meeting notes into a review and a fieldbook, a browser view of the customer record. No AI model is called. The demo uses Node.js 18+ and Git; `npx` may download the package. It creates or resets its separate `.demo` workspace. [Five-minute walkthrough](docs/USAGE.md#new-here-5-minutes).

**In Claude Code**, one command installs every skill as a plugin: `claude plugin install fdeops --marketplace suboss87/fdeops`. The full pack uses more context in each session than `fde` alone.

**In ChatGPT:** FDEOps is listed in the [ChatGPT plugin directory](https://chatgpt.com/plugins/plugins_6ac4838a709881919801a69dca04553d). Add it there to use the task skills in a chat, for example before a customer meeting. The local customer record and the `fde` CLI need an AI coding agent on your own machine. [Install for each agent](docs/install.md#install-by-agent).

<a name="three-things-it-helps-with"></a>

## Where customer work goes wrong

Each skill answers a failure I have seen on customer work. An AI coding agent makes the same mistakes when nothing tells it to check.

### 1. You build what was asked, not what was needed

**The problem.** The customer asks for a chatbot, a dashboard or "AI approvals". The request names a solution. The delay, the cost or the error is often somewhere else, and the numbers in the request are often wrong.

**The fix.** [discover](skills/discover/SKILL.md) traces the work as people do it today, does the arithmetic on the evidence, and names one measure for the first step, its current value and who owns the check. Use it before every build. For a new customer, start with [brief](skills/brief/SKILL.md).

### 2. A request gets treated as an agreement

**The problem.** Someone writes in chat that the sponsor agreed to extra work. The signed scope does not include it, and nobody asked the person who must accept the result.

**The fix.** [who-decides](skills/who-decides/SKILL.md) maps who can approve, block and accept. [scope](skills/scope/SKILL.md) holds the agreed boundary and prices a change. [prioritize](skills/prioritize/SKILL.md) shows what an addition costs and leaves the choice to its owner.

### 3. A demo gets reported as delivery

**The problem.** It ran on your laptop, so the status report says done. Nobody tested it in the customer’s environment, at their volume, against the agreed baseline.

**The fix.** [ship](skills/ship/SKILL.md), [qa](skills/qa/SKILL.md) and [readout](skills/readout/SKILL.md) report what passed, on which revision and environment, and what is still unproven. A passing local test does not establish deployment or customer acceptance. [Verification and its limits](docs/verification.md).

### 4. Your words are not the customer’s words

**The problem.** "Account" means a billing account to finance and a login to the portal team. Two systems both claim the customer record. The integration maps the wrong identifier.

**The fix.** [discover](skills/discover/SKILL.md) builds a domain map: the customer’s terms, the system that owns each record, who may change it, and open conflicts. [integrate](skills/integrate/SKILL.md) reads it before it maps a field.

### 5. The engagement forgets

**The problem.** The customer changed a decision in week three. The next engineer, or your agent in a new session, still works from the week-one version.

**The fix.** [debrief](skills/debrief/SKILL.md) after every customer conversation turns notes into sourced decisions and next actions. [audit](skills/audit/SKILL.md) checks inherited claims against their evidence, and [handoff](skills/handoff/SKILL.md) transfers the work with its open questions.

Between these, [options](skills/options/SKILL.md) and [plan](skills/plan/SKILL.md) choose and sequence an approach, and [build](skills/build/SKILL.md), [debug](skills/debug/SKILL.md) and [review](skills/review/SKILL.md) do the engineering.

<a name="keep-a-customer-record"></a>
<a name="how-skills-work"></a>

For ongoing work, a local Markdown record at `~/fde-engagements/<customer>/.fde/` carries decisions, evidence and next steps between sessions. The coordinator retrieves relevant context and prepares consequential updates for your review. Use [debrief](skills/debrief/SKILL.md) after meetings and [switch-clients](skills/switch-clients/SKILL.md) when changing customers. [How records work](docs/USAGE.md).

## See how the engagement connects

`fde graph` builds a map from the record: people, decisions, deliverables, the customer's terms, systems of record and evidence. Each link comes from a table cell, an approval stamp, an owner line or a source tag. Prose never creates a link. A link that rests on an unconfirmed cell is dashed.

![Engagement map in the fieldbook for a fictional bank's KYC onboarding record: gaps, a selected term and the source of each link](media/engagement-map.gif)

- **Gaps first.** The map lists what the record cannot answer yet: a term with two systems of record, a conflict that nobody decides, a row with no evidence. `fde doctor` reports the same gaps.
- **Select to trace.** Select an item to see each link, its status and the file it comes from. **Expand** shows the whole map in the window; arrow keys move between items.
- **For your agent.** A read-only local MCP server, `fdeops-graph`, answers questions from the same graph. When nothing matches, it says `NOT IN THE RECORD`, so the agent does not guess. [Set it up](mcp/fdeops-graph/README.md).

Run these in the workspace where you started the customer with `@fde`. No customer yet? `npx fdeops demo` builds a fictional record, and the fieldbook file it names at the end includes this map.

```bash
npx fdeops graph --gaps
npx fdeops graph --about "customer"
npx fdeops dashboard --current --open
```

## Other ways in

Claude Code, Codex CLI and GitHub Copilot CLI can install FDEOps as a plugin instead: [commands for each agent](docs/install.md#install-by-agent).

### Use one skill for one task

```bash
npx skills add suboss87/fdeops --skill build
```

Then ask your agent:

```text
Use FDEOps build to add a manual-review fallback to this routing service.
Here are the agreed behavior, repository and checks: ...
```

Each task skill includes the instructions it needs. Use `build` with supplied project context without creating a customer record or installing the coordinator.

Use only the methods the work needs, whether the engagement lasts three days, three weeks or several months. A clear, bounded task can go straight to implementation. Uncertain requirements, dependent teams or production risk may need more discovery and coordination. Reuse the customer’s existing tools and approvals; the skill catalog is not a sequence to complete.

<details>
<summary>Installation requirements and alternatives</summary>

These installation commands use Node.js and Git; the optional record CLI requires Node.js 18+. See [installation and upgrades](docs/install.md) for host-specific invocation, the full pack and alternatives. Installing `fde` includes all underlying instructions, but does not add the separate task names to your agent's menu.

</details>

## Choose a skill

<a name="task-skills"></a>

**36 task skills + one coordinator, `fde`**. Each task skill works on its own; the coordinator includes all underlying methods.

| Work in front of you | Start with |
|---|---|
| An unclear customer request | `brief`, `discover` |
| Unclear ownership or access | `who-decides`, `earn-trust` |
| An AI idea to check before build time | `build-or-not` |
| A decision about scope or approach | `scope`, `options`, `plan` |
| An implementation or system connection | `build`, `integrate` |
| A failure or a result to verify | `debug`, `review`, `qa`, `evaluate` |
| A release or operating handover | `ship`, `runbook`, `handoff` |
| Meeting notes or a customer update | `debrief`, `readout` |

Start with the task you need, or let `fde` select it. `dashboard` works with saved records; `debrief` can review supplied notes and return a draft. Each skill has a [one-page guide](docs/skills/README.md): when to reach for it, what to say and how to tell it works. [Full skill catalog](docs/skills-reference.md).

<a name="what-a-working-day-looks-like"></a>

<details>
<summary><strong>View your customer records in the fieldbook</strong></summary>

The fieldbook is a read-only browser view of next actions, risks, evidence gaps and results awaiting acceptance.

![Fieldbook showing fictional customer records](media/fieldbook-preview.png)

```bash
npx fdeops dashboard --all --open
```

Copy an action into your agent to continue. Regenerate the view after record updates. [Daily use](docs/USAGE.md).

</details>

<a name="your-records-your-control"></a>
<a name="your-data-stays-yours"></a>

> [!NOTE]
> **Use FDEOps with the setup that fits your work.** Try individual skills with sample data, or use a customer-approved local model or LLM provider for customer projects, including regulated and production work.
>
> Customer records stay in local files. The FDEOps CLI makes no network calls; your AI coding agent’s settings determine what it sends to a model provider. Use data approved for that setup.
>
> [Setup guidance](SECURITY.md#before-customer-work) · [Privacy and masking](PRIVACY.md) · [Terms](TERMS.md) · [Local-model results](docs/verification.md#local-model-results)

> [!IMPORTANT]
> **Install FDEOps only from its official channels:** this repository [github.com/suboss87/fdeops](https://github.com/suboss87/fdeops), the npm package [`fdeops`](https://www.npmjs.com/package/fdeops), the Claude Code marketplace `suboss87/fdeops`, the [ChatGPT plugin directory listing](https://chatgpt.com/plugins/plugins_6ac4838a709881919801a69dca04553d) and [fdeops.io](https://www.fdeops.io). Copies from other places are not reviewed and can contain harmful code.

## Who this is for

Forward deployed engineers, consultants and delivery teams working across customer meetings, codebases and operating environments. Bring your existing tools, access and customer agreements. Start with one task or use `fde` throughout the engagement.

## Go deeper

[Install or upgrade](docs/install.md) · [Daily use](docs/USAGE.md) · [Worked examples](examples/) · [Skill catalog](docs/skills-reference.md) · [Source connections](mcp/recipes/) · [Repository layout](docs/REPO_LAYOUT.md) · [Verification](docs/verification.md) · [Contribute](CONTRIBUTING.md)

Built and maintained by [Subash Natarajan](https://www.linkedin.com/in/subashn/). [Issues](https://github.com/suboss87/fdeops/issues) · [Discussions](https://github.com/suboss87/fdeops/discussions).

## License

[MIT](LICENSE).
