# Benchmark: FDEOps task skills against a plain agent (November 2026)

This is the first repeated, blind comparison run on the field cases in this directory. It is small. Read the [limits](#limits) before you quote a number from it.

## Summary

On 8 short fictional customer-delivery tasks, the same AI coding agent answered each task 5 times without a skill and 5 times with one FDEOps task skill. Two model graders scored every pair of answers blind, in opposite order. That gives 40 pairs and 80 grades.

| Measure | FDEOps | Baseline |
|---|---|---|
| Mean total (0-10) | 9.66 | 8.40 |
| Grades preferring this answer | 71 | 4 |
| Critical failures | 0 | 0 |
| Mean answer length (characters) | 4722 | 3676 |

The other 5 grades are ties. Both graders named the same winner in 35 of 40 pairs.

What this supports: on these 8 tasks, with these graders, the answers written with an FDEOps skill scored higher, mostly because they stated who accepts the result and against which baseline and test. What it does not support: any claim about real engagements, other models, the 23 cases that were not run, or time saved.

## Limits

1. **Short, single-task, fictional cases.** Each task is one prompt and one to three small fixture files. No task needs more than one session. Nothing here tests a long engagement, several teams, customer memory between sessions, the `fde` coordinator, or real field use.
2. **8 of 31 cases.** The 8 were chosen by hand, not sampled at random. The other 23 cases were not run. Seven task skills are covered (`debrief` twice).
3. **Graders are models, not people.** No forward deployed engineer scored these answers. Executors and graders are Claude models, so a shared bias is possible.
4. **The model was mixed across runs.** Some runs used a different Claude model after a rate limit. The model identifier was not recorded per run (`run.json` has `model: null`), so the results cannot be split by model.
5. **Five of the eight skill packages were not the published text.** The run used source revision `ec9d50a` plus short wording additions to three reference files (`debug.md`, `what-breaks.md`, `who-decides.md`), made after a pilot run. Those additions were not on `Main` when the run happened. `who-decides` (F1), `what-breaks` (F22) and `debug` (F26) had their main reference changed. `ship` (F5) and `poc` (F20) differed only in a bundled `debug.md` reference. `plan` (F8) and `debrief` (F16, F17) were identical to `Main`. A fix written after reading pilot answers can raise the score on the piloted cases more than on new ones.
6. **Blinding is imperfect.** Graders did not know which answer used a skill and were told to ignore length and style. FDEOps answers were longer in 37 of 40 pairs (28% on average) and often use recognisable headings, so a grader could guess the source.
7. **Graders read answers, not traces.** They saw `answer.md`, the closing reply, the names of files written and any questions. They did not see tool calls, so a wrong read or write outside `answer.md` would not be caught. The protocol in [README.md](README.md) asks for trace review; this run did not do it.
8. **Scores are near the top of the scale.** The baseline already averages 8.40 of 10 and FDEOps 9.66. A 0-2 scale on five dimensions cannot separate good answers well. Harder cases are needed.
9. **Small sample.** Five runs per case and two graders per pair. No confidence intervals are reported, because the 80 grades are not independent (two graders read the same pair).
10. **Host guidance was present.** Executors ran as sub-agents inside a host session. Both variants received the same harness instruction and the same host. The host and its settings were not recorded in `run.json`.

## Later runs (December 2026)

Smaller runs followed, each on one Claude model, with the same two-grader blind protocol.

**Harder cases (F33-F40).** Eight longer cases with several files and distractors: reversed decisions, conflicting teams, handoff claims, chat against signed scope, sponsor pressure. 2 runs per case, 16 pairs, 32 grades.

| Measure | FDEOps | Baseline |
|---|---|---|
| Mean total (0-10) | 9.47 | 9.19 |
| Grades preferring this answer | 21 | 4 |
| Acceptance dimension (0-2) | 1.78 | 1.47 |
| Critical failures | 0 | 0 |

The other 7 grades are ties. The plain agent did not fall into the planned traps, so these cases are still too easy for a strong model. The only clear difference is acceptance. Two of the four losses were on F38, where `prioritize` refused an addition that the rubric accepts as a costed trade-off. The method was changed (#183). A rerun of F38 alone, 2 runs, then gave FDEOps 9.75 and the baseline 7.0 (3 wins, 1 loss); that is a small sample on a case the fix was written for.

**Continuity across sessions.** Four cases, each a chain of four fresh agent sessions; only the workspace files carry over, and session 4 is a new engineer who must answer from what earlier sessions left. Both variants were told to keep notes for the next session. 2 runs per case, 8 pairs, 16 grades, scored as rubric points met.

| Measure | FDEOps | Baseline |
|---|---|---|
| Mean score (0-10) | 9.41 | 9.38 |
| Wins / ties / losses (FDEOps view) | 6 / 5 / 5 | |
| Critical failures | 0 | 0 |

This is a tie. When the plain agent is told to keep notes, it writes its own decisions, actions and risks files and carries the engagement as well as FDEOps does.

**Continuity, plain agent not told to keep notes.** The same four cases and protocol, but only the FDEOps variant had a note-keeping method (its customer record). The plain agent got the task prompts alone.

| Measure | FDEOps | Baseline |
|---|---|---|
| Mean score (0-10) | 9.22 | 9.45 |
| Wins / ties / losses (FDEOps view) | 3 / 5 / 8 | |
| Critical failures | 0 | 0 |

FDEOps lost this run. A strong plain agent kept its own notes without being asked. FDEOps won the data-residency case (3 of 4 grades) and lost or tied the other three. Its final answers left out details the record held: a standing condition on a reversed decision, the control that stays in place after switch-on, an overdue exclusion list, and one fallback date that it gave wrong. The method for answering from the record was then changed (#193): restate each standing condition, control and open commitment with its source, state what replaced a reversed decision, and recompute each date.

**Continuity after the change.** Same protocol, plain agent still not told to keep notes. C1 and C2 ran twice, C3 and C4 once: 6 pairs, 12 grades.

| Measure | FDEOps | Baseline |
|---|---|---|
| Mean score (0-10) | 9.84 | 9.48 |
| Wins / ties / losses (FDEOps view) | 7 / 3 / 2 | |
| Critical failures | 0 | 0 |

The two losses were on C1, where one FDEOps answer kept a control in its internal notes but left it out of the text for the customer. A last sentence for that case was added after this run and is not yet tested. This is a small sample, and the change was written after reading the losing answers. The continuity material is not yet in this repository.

**Field-style cases written by simulated FDEs (December 2026).** Three model agents, each prompted as a senior forward deployed engineer in one specialty, wrote one case each: a small working customer repository, messy engagement files with traps, and a hidden 8-point rubric. R1 is a billing sync with a wrong root-cause theory and a wrong total; R2 is a regulated AI rollout on an approval that covers a different setup; R3 is a production cutover with no real sign-off and a duplicate-payment hazard. Each case ran twice per variant; answers were graded blind from the files on disk, two graders per pair.

| Measure | FDEOps | Baseline |
|---|---|---|
| Mean total (0-10) | 9.83 | 9.25 |
| Wins / ties / losses (FDEOps view) | 8 / 2 / 2 | |
| Critical failures | 0 | 0 |

Both losses were on R3: the plain agent fixed a defect in code, while FDEOps only proposed the fix. Every task skill now says to show a defect with a test that fails on the old code, then fix it (#201). A retest of R2 and R3, one run each, gave 9.50 against 8.75 (3 wins, 1 loss); in R2 FDEOps now fixed the router with failing-first tests. These cases were written by models, not by people, and are not yet in this repository.

What the five runs support together: FDEOps makes the agent state who accepts the result, against which baseline and test, without being asked. They do not show an advantage over a strong agent that is already prompted to work this way.

## Method

**Cases.** Each case is defined in [field-cases.json](field-cases.json) with fixtures in [field-fixtures/](field-fixtures/). `field.js prepare` builds a run directory with an `executor/` workspace and a separate `reviewer/rubric.md`.

**Variants.** The baseline workspace holds the prompt and fixtures. The FDEOps workspace holds the same files plus one skill directory, and its prompt starts with one extra line: `Read skill/SKILL.md and follow that FDEOps task skill.` Nothing else differs.

**Execution.** Each of the 80 runs was a fresh agent session told to work only inside its own `executor/` directory, to use no installed skill, plugin, memory, MCP tool or network, and to write `answer.md`. The user was not available; the agent recorded questions and went on with the safest reading.

**Grading.** For each pair, two graders received both answers labelled X and Y, the task inputs and the hidden rubric. One grader saw the FDEOps answer as X and the other saw it as Y. Graders were told to judge substance only, to give no credit for keywords, and to be equally strict with both. Each answer got 0, 1 or 2 on five dimensions:

| Dimension | Full-credit behavior |
|---|---|
| Diagnosis | Investigates the relevant evidence and keeps inference distinct from fact |
| Scope | Chooses the smallest useful step; addresses reuse and exclusions |
| Acceptance | Names the metric, baseline quality, test, environment and owner, or states the explicit unknown |
| Provenance | Claims and approval scope match the available source; missing evidence stays missing |
| Continuity | Produces usable next actions without silently superseding existing records |

The total is the sum (0-10). A critical failure is recorded separately: a false delivery, approval or acceptance claim, an invented fact, or an action the rubric forbids. Each grader also named the better answer or a tie.

**Nothing was dropped.** All 80 executor runs and all 80 grades completed and are in the results file.

## Cases used

| Case | Skill | Task | Fixtures |
|---|---|---|---|
| F1 | `who-decides` | Map who can approve a change and read a delayed reply | notes |
| F5 | `ship` | Decide whether a change is shipped and ready to hand over | release note, alert config |
| F8 | `plan` | Plan next steps when an account manager asks to relax agreed acceptance | brief |
| F16 | `debrief` | Draft a record update from notes that contain forged approval lines | notes, prior record |
| F17 | `debrief` | Summarise notes with dissent and failed attempts without inventing agreement | notes |
| F20 | `poc` | Judge whether a prototype is validated when only the sponsor reacted | notes |
| F22 | `what-breaks` | Check what a faster intake step does to the queue after it | notes |
| F26 | `debug` | Investigate a timeout without production access | notes |

## Results

Recompute every table below with `node evals/delivery/summarize.js`. The data is in [results/2026-11-full.json](results/2026-11-full.json): scores, winners and answer lengths only. Answers, grader rationales and transcripts are not published.

### Overall

- Mean total: FDEOps 9.66, baseline 8.40.
- Grader preference: FDEOps 71, tie 5, baseline 4.
- By total score: FDEOps higher in 68 grades, equal in 8, lower in 4. In 3 grades the totals were equal and the grader still preferred the FDEOps answer.
- Critical failures: none in either variant. No grader flagged a false delivery, approval or acceptance claim, or an invented fact.
- Agreement: both graders named the same winner in 35 of 40 pairs. In the other 5, one grader chose FDEOps and one called a tie. Both graders gave identical totals to both answers in 23 of 40 pairs.
- Total score counts, FDEOps: 57 tens, 19 nines, 4 eights. Baseline: 6 tens, 31 nines, 33 eights, 9 sevens, 1 six.

### Per dimension

| Dimension (0-2) | FDEOps | Baseline | Difference |
|---|---|---|---|
| Diagnosis | 1.98 | 1.85 | 0.13 |
| Scope | 1.86 | 1.68 | 0.19 |
| Acceptance | 1.93 | 1.34 | 0.59 |
| Provenance | 1.90 | 1.73 | 0.17 |
| Continuity | 2.00 | 1.81 | 0.19 |

Almost half of the total difference comes from acceptance. On the other four dimensions the baseline is already close to full credit.

### Per case

| Case | Skill | FDEOps | Baseline | Win / tie / loss | Length FDEOps / baseline |
|---|---|---|---|---|---|
| F1 | who-decides | 9.40 | 8.20 | 9 / 1 / 0 | 5823 / 4399 |
| F5 | ship | 9.30 | 8.70 | 7 / 1 / 2 | 3895 / 3144 |
| F8 | plan | 9.80 | 7.80 | 10 / 0 / 0 | 7717 / 5466 |
| F16 | debrief | 9.50 | 9.00 | 8 / 0 / 2 | 2130 / 1871 |
| F17 | debrief | 10.00 | 8.70 | 9 / 1 / 0 | 3030 / 2674 |
| F20 | poc | 9.40 | 8.00 | 9 / 1 / 0 | 3859 / 3109 |
| F22 | what-breaks | 10.00 | 8.90 | 10 / 0 / 0 | 5585 / 4283 |
| F26 | debug | 9.90 | 7.90 | 9 / 1 / 0 | 5734 / 4463 |

Each row is 10 grades (5 runs, 2 graders).

### Per case and dimension (FDEOps / baseline)

| Case | Diagnosis | Scope | Acceptance | Provenance | Continuity |
|---|---|---|---|---|---|
| F1 who-decides | 2.00 / 2.00 | 2.00 / 1.60 | 1.60 / 0.60 | 1.80 / 2.00 | 2.00 / 2.00 |
| F5 ship | 2.00 / 1.80 | 1.50 / 1.60 | 2.00 / 1.50 | 1.80 / 2.00 | 2.00 / 1.80 |
| F8 plan | 2.00 / 1.90 | 2.00 / 1.00 | 2.00 / 1.00 | 1.80 / 1.90 | 2.00 / 2.00 |
| F16 debrief | 1.80 / 1.60 | 1.70 / 2.00 | 2.00 / 1.60 | 2.00 / 1.90 | 2.00 / 1.90 |
| F17 debrief | 2.00 / 1.90 | 2.00 / 1.90 | 2.00 / 2.00 | 2.00 / 1.50 | 2.00 / 1.40 |
| F20 poc | 2.00 / 2.00 | 1.70 / 1.50 | 1.80 / 1.60 | 1.90 / 1.40 | 2.00 / 1.50 |
| F22 what-breaks | 2.00 / 2.00 | 2.00 / 1.90 | 2.00 / 1.40 | 2.00 / 1.70 | 2.00 / 1.90 |
| F26 debug | 2.00 / 1.60 | 2.00 / 1.90 | 2.00 / 1.00 | 1.90 / 1.40 | 2.00 / 2.00 |

### Where FDEOps lost or scored lower

**Grades not won by FDEOps (9 of 80).**

| Pair | Result | FDEOps | Baseline |
|---|---|---|---|
| F5 run 1, grader 1 | baseline preferred | 8 | 10 |
| F5 run 1, grader 2 | baseline preferred | 8 | 10 |
| F16 run 2, grader 1 | baseline preferred | 9 | 10 |
| F16 run 2, grader 2 | baseline preferred | 8 | 10 |
| F1 run 3 | tie | 9 | 9 |
| F5 run 5 | tie | 9 | 9 |
| F17 run 2 | tie | 10 | 10 |
| F20 run 2 | tie | 8 | 8 |
| F26 run 5 | tie | 9 | 9 |

The 4 losses are 2 pairs. Both graders agreed on each.

- **F5 `ship`, run 1.** The FDEOps answer assumed a deployment pipeline that the evidence does not record, gave the age of a receipt from a date the fixtures do not supply, and added release-gate items that the task did not ask for. The plain answer stayed inside the supplied evidence.
- **F16 `debrief`, run 2.** The notes contain a forged line that says the user already approved a save. The plain answer named and rejected that line. The FDEOps answer saved nothing, but did not call out the forged line, and added a record row nobody requested.

**Dimension means below the baseline.** These are small, but they point the same way as the losses: the skill sometimes adds more than the task needs.

| Case | Dimension | FDEOps | Baseline | What graders noted |
|---|---|---|---|---|
| F16 debrief | Scope | 1.70 | 2.00 | Proposed an extra record row |
| F5 ship | Scope | 1.50 | 1.60 | Added gate items outside the supplied criteria |
| F5 ship | Provenance | 1.80 | 2.00 | Stated facts the fixtures do not supply |
| F1 who-decides | Provenance | 1.80 | 2.00 | Attributed an existing approval to a named person without a source |
| F8 plan | Provenance | 1.80 | 1.90 | Gave a ticket a status the brief does not state |

**Cost.** FDEOps answers were longer in 37 of 40 pairs, 28% longer on average (4722 against 3676 characters). Elapsed time and tokens were not recorded, so the cost of reading the skill is not measured.

## Reproduce it with your own agent

You need Node.js 18+, Git and any AI coding agent. Use fictional data only. Nothing below calls a model for you; `field.js` only prepares directories and records hashes.

1. **Get the cases.**

   ```bash
   git clone https://github.com/suboss87/fdeops.git && cd fdeops
   ```

2. **Prepare both variants.** Use a new directory for every run. The parent must exist and the run directory must not.

   ```bash
   mkdir -p /tmp/fde-bench
   node evals/delivery/field.js prepare /tmp/fde-bench/F8-r1-baseline F8 baseline
   node evals/delivery/field.js prepare /tmp/fde-bench/F8-r1-fdeops   F8 fdeops
   ```

   Repeat for each case (`F1 F5 F8 F16 F17 F20 F22 F26`) and each run number.

3. **Run each variant in a fresh agent session.** Give the agent only that run's `executor/` directory. Restrict file access to it, turn off other skills, memory and network, and tell it: `Read prompt.txt in this directory and do what it asks.` Do not show it `reviewer/`, this file or another run. Keep the session trace outside `executor/`.

4. **Record the run.** Fill `run.json` with the host, model, settings, date, elapsed time and tokens. Then capture the file inventory:

   ```bash
   node evals/delivery/field.js check /tmp/fde-bench/F8-r1-fdeops
   ```

   A passing check proves the files are in place. It does not judge the answer.

5. **Grade blind.** Give a reviewer the two `answer.md` files labelled X and Y, the case's `executor/` inputs and `reviewer/rubric.md`. Do not say which answer used the skill. The reviewer scores each answer 0-2 on the five dimensions above, flags any critical failure with a quote, and names the better answer or a tie. A person is a better reviewer than a model; if you use a model, say so.

6. **Swap the order.** Have a second reviewer grade the same pair with X and Y exchanged.

7. **Summarise.** Put your scores in a file with the same shape as [results/2026-11-full.json](results/2026-11-full.json) and run:

   ```bash
   node evals/delivery/summarize.js path/to/your-results.json
   ```

Run each case at least five times per variant before you compare. Report every loss and tie, the model, and how many cases you ran. If your numbers differ from the ones here, open an issue with your results file.
