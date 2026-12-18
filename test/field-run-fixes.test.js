const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')

function fixture(t, extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-field-run-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const home = path.join(dir, 'home'), cwd = path.join(dir, 'workspace'); fs.mkdirSync(home); fs.mkdirSync(cwd)
  const env = { ...process.env, HOME: home, USERPROFILE: home, FDEOPS_ENGAGEMENT: '', FDEOS_ENGAGEMENT: '', FDEOPS_ENGAGEMENTS_ROOT: path.join(dir, 'clients'), ...extraEnv }
  const run = args => spawnSync(process.execPath, [path.resolve(__dirname, '../bin/fde.js'), ...args], { cwd, env, encoding: 'utf8' })
  assert.equal(run(['resume', '--init', 'acme']).status, 0)
  const eng = path.join(dir, 'clients/acme/.fde')
  const read = file => fs.readFileSync(path.join(eng, file), 'utf8')
  return { eng, cwd, run, read }
}

test('a phase change keeps the Current state heading of a fresh context.md', t => {
  const f = fixture(t)
  assert.match(f.read('context.md'), /## Current state/)
  assert.equal(f.run(['log', 'phase', 'discover']).status, 0)
  assert.match(f.read('context.md'), /## Current state/)
})

test('one undo removes every entry of the last debrief', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'decision: KEEP_X chosen [source: m 2026-12-15]\ncontact: Devon asked for KEEP_Y [source: m 2026-12-15]\nPlain KEEP_Z line.\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  const all = () => ['decisions.md', 'stakeholders.md', 'context.md'].map(f.read).join('\n')
  assert.match(all(), /KEEP_X/); assert.match(all(), /KEEP_Y/); assert.match(all(), /KEEP_Z/)
  const undo = f.run(['log', '--undo'])
  assert.equal(undo.status, 0, undo.stderr)
  assert.match(undo.stdout, /undid last debrief/)
  assert.doesNotMatch(all(), /KEEP_X|KEEP_Y|KEEP_Z/)
  assert.equal(f.run(['log', '--undo']).status, 1)
})

test('undo restores the next action a debrief replaced', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'next: FIRST_ACTION\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0); assert.equal(f.run(['debrief', '--apply']).status, 0)
  fs.writeFileSync(notes, 'next: SECOND_ACTION\nPlain SECOND_LINE.\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0); assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(f.read('context.md'), /SECOND_ACTION/)
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.match(f.read('context.md'), /FIRST_ACTION/)
  assert.doesNotMatch(f.read('context.md'), /SECOND_ACTION|SECOND_LINE/)
})

test('a repeated line from an earlier debrief stays after undo', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'Plain SAME_LINE.\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0); assert.equal(f.run(['debrief', '--apply']).status, 0)
  fs.writeFileSync(notes, 'Plain SAME_LINE.\n')
  assert.equal(f.run(['debrief', '--smart', notes, '--allow-replay']).status, 0); assert.equal(f.run(['debrief', '--apply', '--allow-replay']).status, 0)
  const before = f.read('context.md').split('SAME_LINE').length - 1
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.equal(f.read('context.md').split('SAME_LINE').length - 1, before - 1)
})

test('undo refuses when a record changed after the debrief', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'decision: KEEP_D [source: m 2026-12-15]\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0); assert.equal(f.run(['debrief', '--apply']).status, 0)
  fs.appendFileSync(path.join(f.eng, 'decisions.md'), '\nHAND_EDIT\n')
  const undo = f.run(['log', '--undo'])
  assert.equal(undo.status, 1); assert.match(undo.stderr, /changed after it/)
  assert.match(f.read('decisions.md'), /HAND_EDIT/)
})

test('a failed debrief keeps the undo record of the last write', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'LOGGED_D [source: m 2026-12-15]']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'decision: DEBRIEF_D [source: m 2026-12-15]\nrisk: DEBRIEF_R [source: m 2026-12-15]\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0)
  fs.writeFileSync(path.join(f.eng, 'risks.md.lock'), 'other writer')
  assert.equal(f.run(['debrief', '--apply']).status, 1)
  fs.unlinkSync(path.join(f.eng, 'risks.md.lock'))
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.doesNotMatch(f.read('decisions.md'), /LOGGED_D|DEBRIEF_D/)
})

test('undo steps back through more than one write', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'UNDO_FIRST unsourced']).status, 0)
  assert.equal(f.run(['log', 'contact', 'UNDO_SECOND met [source: call 2026-12-15]']).status, 0)
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.doesNotMatch(f.read('decisions.md'), /UNDO_FIRST/)
  assert.equal(f.run(['log', '--undo']).status, 1)
})

test('a plain note applied again is not added to context twice', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  for (let i = 0; i < 2; i++) {
    fs.writeFileSync(notes, 'Coffee machine REPLAY_PLAIN is broken.\n')
    assert.equal(f.run(['debrief', '--smart', notes]).status, 0)
    assert.equal(f.run(['debrief', '--apply']).status, 0)
  }
  assert.equal(f.read('context.md').split('REPLAY_PLAIN').length - 1, 1)
})

test('undoing a delivery row after a debrief leaves the debrief undoable', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'delivery: S1|cost-save|2h|1h|pending|demo|revert [source: m 2026-12-15]\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0); assert.equal(f.run(['debrief', '--apply']).status, 0)
  const afterDebrief = f.read('delivery.md')
  assert.equal(f.run(['log', 'delivery', 'S2|cost-save|3h|-|pending|-|revert']).status, 0)
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.equal(f.read('delivery.md'), afterDebrief)
  const undo = f.run(['log', '--undo'])
  assert.equal(undo.status, 0, undo.stderr)
})

test('undo --skip moves past a step that changed afterwards', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'SKIP_OLDER unsourced']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'risk: SKIP_NEWER risk [source: m 2026-12-15]\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0); assert.equal(f.run(['debrief', '--apply']).status, 0)
  fs.appendFileSync(path.join(f.eng, 'risks.md'), '\nHAND_EDIT\n')
  assert.equal(f.run(['log', '--undo']).status, 1)
  assert.equal(f.run(['log', '--undo', '--skip']).status, 0)
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.doesNotMatch(f.read('decisions.md'), /SKIP_OLDER/)
  assert.match(f.read('risks.md'), /HAND_EDIT/)
})

test('the replaced next action is kept as a note', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'next: OLD_NEXT_ACTION\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0); assert.equal(f.run(['debrief', '--apply']).status, 0)
  fs.writeFileSync(notes, 'OLD_NEXT_ACTION\nnext: NEW_NEXT_ACTION\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0); assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(f.read('context.md'), /OLD_NEXT_ACTION/)
  assert.match(f.read('context.md'), /NEW_NEXT_ACTION/)
})

test('two next lines in one debrief keep both', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'next: FIRST_NEXT export the data\nnext: SECOND_NEXT book the review\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0); assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(f.read('context.md'), /FIRST_NEXT/); assert.match(f.read('context.md'), /SECOND_NEXT/)
})

test('a source typed at the end of a delivery row goes to the Evidence cell', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'S1|cost-save|2h|1h|Priya Okafor 2027-01-16|evals.md|flag off [source: Priya Okafor, readout 2027-01-16]']).status, 0)
  const row = f.read('delivery.md').split('\n').find(l => l.includes('S1'))
  const cells = row.split('|').map(c => c.trim())
  assert.match(cells[7], /evals\.md \[source: Priya Okafor/)
  assert.equal(cells[8], 'flag off')
})

test('a signer written as "Name - role" counts as named', t => {
  const f = fixture(t)
  const p = path.join(f.eng, 'success.md')
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/^\*\*Stakeholder who signs off:\*\*.*$/m, '**Stakeholder who signs off:** Priya Okafor - phase 1 acceptance'))
  assert.doesNotMatch(f.run(['doctor', '--ready']).stdout, /needs a named customer-side signer/)
})

test('unsourced decisions applied again are not duplicated', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  for (let i = 0; i < 2; i++) {
    fs.writeFileSync(notes, 'decision: REPEAT_DECISION keep the pilot small\n')
    assert.equal(f.run(['debrief', '--smart', notes]).status, 0); assert.equal(f.run(['debrief', '--apply']).status, 0)
  }
  assert.equal(f.read('decisions.md').split('REPEAT_DECISION').length - 1, 1)
})

test('the FDE AI tool policy alone does not put AI in the shipped product', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'trust-profile.md'), '\n## AI policy\nStatus: permitted-with-review (repo only)\nSource: Mara, 2026-12-15\n')
  assert.equal(f.run(['log', 'phase', 'ship']).status, 0)
  assert.doesNotMatch(f.run(['doctor']).stdout, /AI in scope/)
})

test('an AI policy that describes AI in the product still requires an eval receipt', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'trust-profile.md'), '\n## AI policy\nStatus: permitted-with-review\nThe shipped triage assistant drafts replies that an agent reviews before sending.\n')
  assert.equal(f.run(['log', 'phase', 'ship']).status, 1)
  assert.equal(f.run(['log', 'phase', 'ship', '--force']).status, 0)
  assert.match(f.run(['doctor']).stdout, /AI in scope/)
})

test('a decision-rights table above the people table does not hide stakeholders', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'stakeholders.md'), [
    '# Stakeholders', '',
    '## Decision rights',
    '| Decision / responsibility | Person or mechanism | Scope | Source | Status / next action |',
    '|---|---|---|---|---|',
    '| Approve go-live | Mara Lin | production | kickoff 2026-12-10 | confirmed |', '',
    '## People',
    '| Who | Role | Signal | Last evidence | Notes |',
    '|---|---|---|---|---|',
    '| Mara Lin | Sponsor | green | kickoff 2026-12-10 | wants a weekly demo |', '',
  ].join('\n'))
  fs.appendFileSync(path.join(f.eng, 'decisions.md'), '\n- [2026-12-10] Go live in January [approved: Mara Lin] [source: kickoff 2026-12-10]\n')
  assert.doesNotMatch(f.run(['graph', '--gaps']).stdout, /not in stakeholders\.md/)
  assert.match(f.run(['prep']).stdout, /Mara Lin - Sponsor/)
})

test('a measured but unaccepted value row is flagged in phase outcome', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'retry slice | cost-save | 20% fewer failures | 18% fewer failures | pending | run log 2026-12-14 [source: ci run 2026-12-14] | revert flag']).status, 0)
  assert.equal(f.run(['log', 'phase', 'outcome']).status, 0)
  assert.match(f.run(['doctor']).stdout, /measured but not accepted/)
  assert.match(f.run(['handoff']).stdout, /measured but not accepted/)
})

test('an open CRITICAL assumption blocks the move to plan unless forced', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'assumptions.md'), [
    '',
    '| # | Assumption | Kind | Blast radius | How we test | Status | Evidence |',
    '|---|------------|------|--------------|-------------|--------|----------|',
    '| 1 | ASSUME_API_LIMIT holds | FACT | CRITICAL | load test | OPEN | |',
    '| 2 | ASSUME_DATA_CLEAN enough | UNKNOWN | CRITICAL | sample 200 rows | OPEN | |',
    '| 3 | ASSUME_MINOR detail | FACT | CONVENIENCE | ask | OPEN | |', '',
  ].join('\n'))
  const ready = f.run(['doctor', '--ready']).stdout
  assert.match(ready, /ASSUME_API_LIMIT/); assert.match(ready, /ASSUME_DATA_CLEAN/); assert.doesNotMatch(ready, /ASSUME_MINOR/)
  const blocked = f.run(['log', 'phase', 'plan'])
  assert.equal(blocked.status, 1); assert.match(blocked.stderr, /refused/); assert.match(blocked.stderr, /--force/)
  assert.doesNotMatch(f.read('context.md'), /\*\*Phase:\*\* plan/)
  const forced = f.run(['log', 'phase', 'plan', '--force'])
  assert.equal(forced.status, 0, forced.stderr)
  assert.match(f.read('context.md'), /\*\*Phase:\*\* plan/)
})

test('a table row with a Source cell counts as sourced in receipts', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'decisions.md'), [
    '',
    '| Decision | Owner | Source |',
    '|---|---|---|',
    '| Use the ERPX_SOURCED connector | Mara | kickoff 2026-12-10 |',
    '| Drop the ERPX_TBD batch job | Mara | tbd |', '',
  ].join('\n'))
  const out = f.run(['receipts', 'ERPX']).stdout
  assert.match(out, /ERPX_SOURCED[^\n]*\[source: kickoff 2026-12-10\]/)
  assert.doesNotMatch(out, /ERPX_SOURCED[^\n]*\[source missing\]/)
  assert.match(out, /ERPX_TBD[^\n]*\[source missing\]/)
})

test('fde log usage shows the source syntax and an unsourced entry gets the hint', t => {
  const f = fixture(t)
  assert.match(f.run(['log']).stderr, /\[source: who, date\]/)
  const help = f.run(['help'])
  assert.match(help.stdout + help.stderr, /\[source: who, date\]/)
  assert.match(f.run(['log', 'risk', 'vendor API rate limit unknown']).stdout, /\[source: /)
})

test('triage and doctor never cut an alias token in half', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'contact', 'Mara a1@example.com b2@example.com c3@example.com d4@example.com asked for access', '--signal', 'amber']).status, 0)
  const out = f.run(['doctor']).stdout
  assert.match(out, /\[\[email:[a-f0-9]{16}\]\]/)
  assert.doesNotMatch(out.replace(/\[\[(?:email|phone|identifier|credential|term):[a-f0-9]{16}\]\]/g, ''), /\[\[/)
})

test('doctor says how to create evals.md when AI is in scope and it is missing', t => {
  const f = fixture(t)
  assert.equal(fs.existsSync(path.join(f.eng, 'evals.md')), false)
  assert.equal(f.run(['log', 'decision', 'AI in scope: the triage assistant drafts replies [source: kickoff 2026-12-10]']).status, 0)
  assert.equal(f.run(['log', 'phase', 'ship']).status, 1)
  assert.equal(f.run(['log', 'phase', 'ship', '--force']).status, 0)
  assert.match(f.run(['doctor']).stdout, /create evals\.md/)
})

function gitConfig(t, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-gitcfg-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'gitconfig'); fs.writeFileSync(file, body)
  return { GIT_CONFIG_GLOBAL: file, GIT_CONFIG_NOSYSTEM: '1', XDG_CONFIG_HOME: dir, USER: 'osloginmarker', LOGNAME: 'osloginmarker', USERNAME: 'osloginmarker' }
}

test('the OS login name never enters the owner file or log lines', t => {
  const f = fixture(t, gitConfig(t, ''))
  assert.equal(f.run(['log', 'decision', 'keep scope [source: kickoff 2026-12-10]']).status, 0)
  assert.doesNotMatch(f.read('.owner'), /osloginmarker/)
  assert.doesNotMatch(f.read('decisions.md'), /osloginmarker/)
  assert.match(f.read('decisions.md'), /\[@fde\] keep scope/)
})

test('an owner file made from the OS login by an older version is replaced', t => {
  const f = fixture(t, gitConfig(t, ''))
  fs.writeFileSync(path.join(f.eng, '.owner'), 'name: osloginmarker\nemail: osloginmarker@local\n')
  assert.equal(f.run(['log', 'decision', 'keep scope [source: kickoff 2026-12-10]']).status, 0)
  assert.doesNotMatch(f.read('.owner'), /osloginmarker/)
  assert.match(f.read('decisions.md'), /\[@fde\] keep scope/)
})

test('an owner someone set stays as it is', t => {
  const f = fixture(t, gitConfig(t, ''))
  assert.equal(f.run(['owner', 'set', 'casey@firm.example', 'Casey Field']).status, 0)
  assert.equal(f.run(['log', 'decision', 'keep scope [source: kickoff 2026-12-10]']).status, 0)
  assert.match(f.read('.owner'), /email: casey@firm\.example/)
  assert.match(f.read('decisions.md'), /\[@casey\] keep scope/)
})

test('an owner chosen with fde owner set stays even when it matches the login', t => {
  const f = fixture(t, gitConfig(t, ''))
  assert.equal(f.run(['owner', 'set', 'osloginmarker@local', 'osloginmarker']).status, 0)
  assert.equal(f.run(['log', 'decision', 'keep scope [source: kickoff 2026-12-10]']).status, 0)
  assert.match(f.read('.owner'), /email: osloginmarker@local/)
})

test('a CRITICAL follow-up still OPEN blocks plan, also when replanning', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'assumptions.md'), [
    '',
    '| # | Assumption | Kind | Blast radius | How we test | Status | Evidence |',
    '|---|------------|------|--------------|-------------|--------|----------|',
    '| 1 | ASSUME_FOLLOWUP data clean | UNKNOWN | CRITICAL | sample | PARTIAL → OPEN follow-up | |', '',
  ].join('\n'))
  assert.match(f.run(['doctor', '--ready']).stdout, /ASSUME_FOLLOWUP/)
  assert.equal(f.run(['log', 'phase', 'plan']).status, 1)
  assert.equal(f.run(['log', 'phase', 'ship', '--force']).status, 0)
  const back = f.run(['log', 'phase', 'plan'])
  assert.equal(back.status, 1); assert.match(back.stderr, /refused/)
})

test('a configured git user name is used for the owner instead of the OS login', t => {
  const f = fixture(t, gitConfig(t, '[user]\n\tname = Casey Field\n'))
  assert.equal(f.run(['log', 'decision', 'keep scope [source: kickoff 2026-12-10]']).status, 0)
  assert.match(f.read('.owner'), /name: Casey Field/)
  assert.doesNotMatch(f.read('.owner') + f.read('decisions.md'), /osloginmarker/)
})

test('a decision-rights row links its decider and an unknown decider is a graph gap', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'stakeholders.md'), [
    '# Stakeholders', '',
    '## Decision rights',
    '| Decision | Who decides | Status |',
    '|---|---|---|',
    '| RightsGolive approval | Mara Lin | confirmed |',
    '| RightsRelease to production | unknown | open |',
    '| RightsSchedule change | TBD (Mara to confirm) | open |',
    '| RightsBlank budget | | open |', '',
    '## People',
    '| Who | Signal | Notes |',
    '|---|---|---|',
    '| Mara Lin | green | sponsor |', '',
  ].join('\n'))
  const graph = f.run(['graph']).stdout
  assert.match(graph, /RightsGolive approval[^\n]*\n\s+-> decided by: Mara Lin/)
  for (const open of ['RightsRelease', 'RightsSchedule', 'RightsBlank']) assert.match(graph, new RegExp(`${open}[^\\n]*nobody decides`))
  assert.doesNotMatch(graph, /RightsGolive[^\n]*nobody decides/)
  assert.match(f.run(['graph', '--gaps']).stdout, /3 decision right\(s\) name nobody who decides/)
  assert.doesNotMatch(f.run(['prep']).stdout, /\] Rights/)
})

test('the move to close is refused while close checks block, unless forced', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'risk', 'CLOSE_RISK vendor API rate limit unknown [source: m 2026-12-15]']).status, 0)
  const blocked = f.run(['log', 'phase', 'close'])
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /refused/)
  assert.match(blocked.stderr, /1 open risk/)
  assert.match(blocked.stderr, /no value bucket/)
  assert.match(blocked.stderr, /--force/)
  assert.doesNotMatch(f.read('context.md'), /\*\*Phase:\*\* close/)
  const forced = f.run(['log', 'phase', 'close', '--force'])
  assert.equal(forced.status, 0, forced.stderr)
  assert.match(forced.stderr, /warning: moving to close/)
  assert.match(f.read('context.md'), /\*\*Phase:\*\* close/)
})

test('a next action with a past due date is flagged by doctor and status', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'next: send the export sample to Mei by 2020-01-06 [source: kickoff 2019-12-20]\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.match(f.run(['doctor']).stdout, /next action is overdue \(due 2020-01-06\)/)
  assert.match(f.run(['status']).stdout, /next action overdue \(due 2020-01-06\)/)
  fs.writeFileSync(notes, 'next: book the readout (due 2099-01-06) [source: kickoff 2019-12-20]\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.doesNotMatch(f.run(['doctor']).stdout, /overdue/)
  assert.doesNotMatch(f.run(['status']).stdout, /overdue/)
})

test('debrief entries take the meeting date from the notes or --date', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, '# Kickoff 2026-12-10\ndecision: DATED_HEADING keep the pilot small [source: kickoff 2026-12-10]\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0); assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(f.read('decisions.md'), /- \[2026-12-10\] [^\n]*DATED_HEADING/)
  fs.writeFileSync(notes, '---\ndate: 2026-12-11\n---\nrisk: DATED_FRONT export may slip [source: sync 2026-12-11]\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.match(f.read('risks.md'), /- \[2026-12-11\] [^\n]*DATED_FRONT/)
  fs.writeFileSync(notes, 'contact: Mei Chen DATED_FLAG asked for the sample [source: call 2026-12-09]\n')
  assert.equal(f.run(['debrief', '--smart', notes, '--date', '2026-12-09']).status, 0); assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(f.read('stakeholders.md'), /- \[2026-12-09\] [^\n]*DATED_FLAG/)
  assert.equal(f.run(['debrief', notes, '--date', '2026-13-40']).status, 1)
  fs.writeFileSync(notes, 'decision: DATED_NONE keep it [source: m 2026-12-01]\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.doesNotMatch(f.read('decisions.md'), /- \[2026-12-01\] [^\n]*DATED_NONE/)
})

test('a private block that crosses the date front matter stays private', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, '---\ndate: 2026-12-11\n<private>\n---\nPRIV_SECRET merger code name\n</private>\ndecision: keep the pilot small [source: sync 2026-12-11]\n')
  const dry = f.run(['debrief', '--dry-run', notes])
  assert.doesNotMatch(dry.stdout + dry.stderr, /PRIV_SECRET/)
  assert.equal(f.run(['debrief', notes]).status, 0)
  const outside = name => f.read(name).replace(/<private>[\s\S]*?<\/private>/g, '')
  for (const name of ['context.md', 'decisions.md', 'risks.md', 'stakeholders.md']) assert.doesNotMatch(outside(name), /PRIV_SECRET/)
})

test('smart debrief keeps a heading date even when the heading routes as a risk', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, '# Release risk review 2026-12-10\ndecision: DATED_RISKHEAD ship behind a flag [source: review 2026-12-10]\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0)
  assert.match(f.read('.debrief-propose'), /^date: 2026-12-10\n/)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(f.read('decisions.md'), /- \[2026-12-10\] [^\n]*DATED_RISKHEAD/)
})

test('a later accepted row for a slice clears the earlier measured row', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'retry slice | cost-save | 20% fewer failures | 18% fewer failures | pending | run log 2026-12-14 [source: ci run 2026-12-14] | revert flag']).status, 0)
  assert.equal(f.run(['log', 'delivery', 'retry slice | cost-save | 20% fewer failures | 18% fewer failures | Priya Okafor 2026-12-15 | run log 2026-12-14 [source: ci run 2026-12-14] | revert flag']).status, 0)
  assert.equal(f.run(['log', 'phase', 'outcome']).status, 0)
  assert.doesNotMatch(f.run(['doctor']).stdout, /measured but not accepted/)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /measured but not accepted/)
})

test('a NO-SHIP eval verdict is not an eval receipt for close', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'AI in scope: the triage assistant drafts replies [source: kickoff 2026-12-10]']).status, 0)
  fs.writeFileSync(path.join(f.eng, 'evals.md'), '# Evals\n\nLast run: 2026-12-14\n\n- **Verdict:** NO-SHIP\n')
  const blocked = f.run(['log', 'phase', 'close'])
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /latest eval verdict in evals\.md is NO-SHIP/)
  assert.doesNotMatch(blocked.stderr, /no eval receipt/)
})

test('a NO-SHIP verdict blocks close without any AI keyword in the record', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'evals.md'), '# Evals\n\n- **Verdict:** SHIP\n\n## Rerun\n\n- **Verdict:** NO-SHIP\n')
  const blocked = f.run(['log', 'phase', 'close'])
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /NO-SHIP/)
  assert.equal(f.run(['log', 'phase', 'close', '--force']).status, 0)
  assert.match(f.run(['doctor']).stdout, /latest eval verdict in evals\.md is NO-SHIP/)
})

test('a brief that asks for an AI feature puts AI in scope without the phrase', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'brief.md'), '\nWe need an AI triage assistant for dispute emails.\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /AI in scope but no eval receipt/)
})

test('replaying the same unsourced notes adds no contact, signer, private block or extra next', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  const body = [
    'contact: Mei Chen REPLAY_CONTACT is supportive of the pilot',
    'signer: Priya Okafor',
    'next: REPLAY_FIRST_NEXT export the sample',
    'next: book the readout',
    '<private>REPLAY_SEALED salary band detail</private>', '',
  ].join('\n')
  const apply = () => {
    fs.writeFileSync(notes, body)
    assert.equal(f.run(['debrief', '--smart', notes]).status, 0)
    assert.equal(f.run(['debrief', '--apply']).status, 0)
  }
  apply(); apply()
  const count = (file, re) => (f.read(file).match(re) || []).length
  assert.equal(count('stakeholders.md', /REPLAY_CONTACT/g), 1)
  assert.equal(count('stakeholders.md', /Priya Okafor signs off/g), 1)
  assert.equal(count('context.md', /Also raised as next: REPLAY_FIRST_NEXT/g), 1)
  assert.equal(count('context.md', /REPLAY_SEALED/g), 1)
})

test('tidy --apply commits an untracked folder it blesses', t => {
  const f = fixture(t)
  fs.mkdirSync(path.join(f.eng, 'retrospectives'), { recursive: true })
  fs.writeFileSync(path.join(f.eng, 'retrospectives', '2026-12-15-acme.md'), '# Retro\n- lesson one\n')
  const out = f.run(['tidy', '--apply'])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, /bless retrospectives\//)
  const status = spawnSync('git', ['status', '--porcelain'], { cwd: f.eng, encoding: 'utf8' }).stdout
  assert.doesNotMatch(status, /retrospectives/)
})

test('close needs one accepted row per value bucket and skips superseded rows', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'fast lane | cost-save | 20% faster | 18% faster | Priya Okafor 2026-12-15 | run log 2026-12-14 [source: ci run 2026-12-14] | revert flag']).status, 0)
  assert.equal(f.run(['log', 'delivery', 'slow lane | cost-save | 10% faster | 9% faster | pending | run log 2026-12-14 [source: ci run 2026-12-14] | revert flag']).status, 0)
  assert.equal(f.run(['log', 'delivery', 'old metric | risk-mitigation | 5 fewer errors | 4 fewer errors | superseded by new metric | run log 2026-12-13 [source: ci run 2026-12-13] | none']).status, 0)
  assert.equal(f.run(['log', 'delivery', 'new metric | risk-mitigation | 5 fewer errors | 6 fewer errors | Priya Okafor 2026-12-15 | run log 2026-12-14 [source: ci run 2026-12-14] | none']).status, 0)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /measured but not accepted/)
})

test('a superseded row with no later row still blocks close', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'only metric | risk-mitigation | 5 fewer errors | 4 fewer errors | superseded | run log 2026-12-13 [source: ci run 2026-12-13] | none']).status, 0)
  assert.match(f.run(['log', 'phase', 'close']).stderr, /1 value ledger row\(s\) measured but not accepted/)
})

test('the same contact words with a new signal color are not skipped as a replay', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  for (const color of ['amber', 'red']) {
    fs.writeFileSync(notes, `contact: Mei Chen COLOR_CHANGE on the export plan [signal:${color}]\n`)
    // Dated notes: an undated color over a dated current signal is history (5.10.3).
    assert.equal(f.run(['debrief', notes, '--date', new Date().toISOString().slice(0, 10)]).status, 0)
  }
  assert.match(f.read('stakeholders.md'), /\[signal:red\] Mei Chen COLOR_CHANGE/)
  assert.match(f.run(['status']).stdout, /\[RED/)
})

test('a private note that differs only in spacing is sealed again', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, '<private>SPACING_NOTE salary band 10</private>\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  fs.writeFileSync(notes, '<private>SPACING_NOTE  salary band 10</private>\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.equal((f.read('context.md').match(/SPACING_NOTE/g) || []).length, 2)
})

test('debrief --date says the date came from --date', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'decision: DATED_FLAGMSG keep it small [source: m 2026-12-09]\n')
  assert.match(f.run(['debrief', '--smart', notes, '--date', '2026-12-09']).stdout, /meeting date from --date/)
})

test('a source written as "kickoff call" keeps the word kickoff', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'use the RCPTX connector, agreed on the kickoff call 2026-12-10']).status, 0)
  assert.match(f.run(['receipts', 'RCPTX']).stdout, /\[source: kickoff call 2026-12-10\]/)
})

test('an operating-map cell that says nobody notices makes no role node', t => {
  const f = fixture(t)
  const p = path.join(f.eng, 'terrain.md')
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/(\| Exception \/ break[^\n]*\n\|[-| ]+\|\n)/, '$1| Fraud dispute on a weekend | nobody until Monday | sits in the fraud inbox | fraud inbox | payment to a fraud account | discovery 2026-12-09 |\n| Dispute in wrong queue | receiving agent | forwards by email | disputes mailbox | 1.5 days | discovery 2026-12-09 |\n'))
  const graph = f.run(['graph']).stdout
  assert.match(graph, /receiving agent/)
  assert.doesNotMatch(graph, /nobody until Monday/)
})

test('status shows the latest signal when two people share the worst level on one day', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'contact', 'Priya Okafor has not replied about the runbook', '--signal', 'amber']).status, 0)
  assert.equal(f.run(['log', 'contact', 'Mei Chen skipped the export review', '--signal', 'amber']).status, 0)
  assert.equal(f.run(['log', 'contact', 'Priya Okafor TRUST_LATEST pushed back on the go-live date', '--signal', 'amber']).status, 0)
  const out = f.run(['status']).stdout
  assert.match(out, /TRUST_LATEST/)
  assert.doesNotMatch(out, /Mei Chen skipped/)
})

test('a superseded row is followed by a re-accepted row for the same slice', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'Invoice match|cost-save|3d to 1d|2.5d|superseded|log 1|off [source: Lena Moss, 2026-12-08]']).status, 0)
  assert.equal(f.run(['log', 'delivery', 'Invoice match|cost-save|3d to 1d|1.2d|Lena Moss 2026-12-12|log 2|off [source: Lena Moss, 2026-12-12]']).status, 0)
  assert.doesNotMatch(f.run(['status', '--current']).stdout, /conflicting withdrawal/)
})

test('replaying the current next action is not counted as routed', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'next: SAME_NEXT book the review\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  const again = f.run(['debrief', notes])
  assert.equal(again.status, 0)
  assert.doesNotMatch(again.stdout, /1 next action/)
})

test('a backfilled approval dated before a withdrawal stays in doubt', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'Invoice match|cost-save|3d to 1d|2.5d|superseded|log 1|off [source: Lena Moss, 2026-12-08]']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'delivery: Invoice match|cost-save|3d to 1d|2.5d|Lena Moss 2026-12-01|log 0|off [source: Lena Moss, 2026-12-01]\n')
  assert.equal(f.run(['debrief', notes, '--date', '2026-12-01']).status, 0)
  assert.match(f.run(['status', '--current']).stdout, /conflicting withdrawal/)
})

test('fde log accept records a customer acceptance that status and close read', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'retry slice | cost-save | 20% fewer failures | 18% fewer failures | pending | run log 2026-12-14 [source: ci run 2026-12-14] | revert flag']).status, 0)
  const unknown = f.run(['log', 'accept', 'no such slice', 'Priya Okafor, 2026-12-14'])
  assert.equal(unknown.status, 1); assert.match(unknown.stderr, /Known slices: "retry slice"/)
  const role = f.run(['log', 'accept', 'retry slice', 'Finance team, 2026-12-14'])
  assert.equal(role.status, 1); assert.match(role.stderr, /not a person name/)
  const ok = f.run(['log', 'accept', 'retry slice', 'Priya Okafor, 2026-12-14', '[source: readout 2026-12-14]'])
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(f.read('delivery.md'), /\| retry slice \| cost-save \|[^\n]*\| Priya Okafor 2026-12-14 \|[^\n]*\[source: readout 2026-12-14\]/)
  assert.match(f.run(['status']).stdout, /accepted by Priya Okafor/)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /measured but not accepted/)
  // The phase change is its own undo step now; the second undo takes back the acceptance.
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.doesNotMatch(f.read('delivery.md'), /Priya Okafor 2026-12-14/)
})

test('fde log person adds or updates a people row and leaves other tables alone', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'stakeholders.md'), [
    '# Stakeholders', '',
    '## Decision rights',
    '| Decision | Who decides | Status |',
    '|---|---|---|',
    '| Approve go-live | Mara Lin | confirmed |', '',
    '## People',
    '| Who | Role | Signal | Last evidence | Notes |',
    '|---|---|---|---|---|',
    '| Mara Lin | Sponsor | green | kickoff 2026-12-10 | wants a weekly demo |', '',
    '## Signal history', '- [2026-12-10] [@fde] [signal:green] Mara Lin happy', '',
  ].join('\n'))
  const before = f.read('stakeholders.md')
  assert.equal(f.run(['log', 'person', 'Mei Chen|Ops lead|amber|call 2026-12-12|worried about export']).status, 0)
  assert.equal(f.run(['log', 'person', 'Mara Lin|Sponsor|red|call 2026-12-13|budget cut']).status, 0)
  const after = f.read('stakeholders.md')
  assert.match(after, /\| Mei Chen \| Ops lead \| amber \| call 2026-12-12 \| worried about export \|/)
  assert.match(after, /\| Mara Lin \| Sponsor \| red \| call 2026-12-13 \| budget cut \|/)
  assert.doesNotMatch(after, /wants a weekly demo/)
  assert.match(after, /\| Approve go-live \| Mara Lin \| confirmed \|/)
  assert.match(after, /- \[2026-12-10\] \[@fde\] \[signal:green\] Mara Lin happy/)
  assert.equal(f.run(['log', 'person', 'Lee|Ops|purple||']).status, 1)
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.equal(f.read('stakeholders.md'), before)
})

test('fde log person creates the people table when it is missing', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'stakeholders.md'), '# Stakeholders\n\n## Signal history\n- [2026-12-10] [@fde] [signal:green] Mara Lin happy\n')
  assert.equal(f.run(['log', 'person', 'Mara Lin|Sponsor|green|kickoff 2026-12-10|']).status, 0)
  assert.match(f.read('stakeholders.md'), /\| Who \| Role \| Signal \| Last evidence \| Notes \|\n\|[-|]+\|\n\| Mara Lin \| Sponsor \| green \| kickoff 2026-12-10 \|  \|\n[\s\S]*## Signal history/)
})

test('fde log risk --retire records the reason and new owner', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'risk', 'RETIRE_ME vendor API rate limit unknown [source: m 2026-12-15]']).status, 0)
  const out = f.run(['log', 'risk', '--retire', 'RETIRE_ME', '--reason', 'vendor confirmed 600 rpm', '--owner', 'Mei Chen'])
  assert.equal(out.status, 0, out.stderr)
  assert.match(f.read('risks.md'), /## Retired[\s\S]*\(retired\)[^\n]*RETIRE_ME[^\n]*\[reason: vendor confirmed 600 rpm\] \[owner: Mei Chen\]/)
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.doesNotMatch(f.read('risks.md'), /\(retired\)[^\n]*RETIRE_ME/)
  const bare = f.run(['log', 'risk', '--retire', 'RETIRE_ME'])
  assert.equal(bare.status, 0); assert.match(bare.stdout, /no --reason/)
})

test('the new writers refuse secret-looking text', t => {
  const f = fixture(t)
  const person = f.run(['log', 'person', 'Mara Lin|Sponsor|green|key AKIAIOSFODNN7EXAMPLE|'])
  assert.equal(person.status, 1); assert.match(person.stderr, /refused: log text looks like/)
  assert.equal(f.run(['log', 'risk', 'SECRET_RISK open item [source: m 2026-12-15]']).status, 0)
  const retire = f.run(['log', 'risk', '--retire', 'SECRET_RISK', '--reason', 'key AKIAIOSFODNN7EXAMPLE'])
  assert.equal(retire.status, 1); assert.match(retire.stderr, /refused: log text looks like/)
})

test('fde log accept dates the row on the acceptance date, writes by header, and replaces a pending source', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), [
    '# Delivery log', '', '## Value ledger', '',
    '| Date | Slice | Promised | Measured | Bucket | Accepted by | Acceptance status | Evidence | Rollback |',
    '|---|---|---|---|---|---|---|---|---|',
    '| 2026-12-02 | retry slice | 20% fewer | 18% fewer | cost-save | pending | pending | pending | revert flag |', '',
  ].join('\n'))
  const ok = f.run(['log', 'accept', 'retry slice', 'Priya Okafor, 2026-12-03', '[source: readout 2026-12-03]'])
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(f.read('delivery.md'), /\n\| 2026-12-03 \| retry slice \| 20% fewer \| 18% fewer \| cost-save \| Priya Okafor 2026-12-03 \| accepted \| \[source: readout 2026-12-03\] \| revert flag \|\n/)
  assert.match(f.run(['status']).stdout, /accepted by Priya Okafor/)
  assert.equal(f.run(['log', 'accept', 'retry slice', 'Priya Okafor', '--date', '2026-12-04']).status, 0)
  assert.match(f.read('delivery.md'), /\n\| 2026-12-04 \| retry slice \|[^\n]*\| Priya Okafor 2026-12-04 \|/)
})

test('fde log accept given before a later withdrawal does not read as current', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), [
    '# Delivery log', '', '## Value ledger', '',
    '| Date | Slice | Bucket | Promised | Measured | Accepted by | Evidence | Rollback |',
    '|------|-------|--------|----------|----------|-------------|----------|----------|',
    '| 2026-12-05 | retry slice | cost-save | 20% fewer | 18% fewer | approval withdrawn 2026-12-05 | [source: email 2026-12-05] | revert flag |', '',
  ].join('\n'))
  assert.equal(f.run(['log', 'accept', 'retry slice', 'Priya Okafor, 2026-12-03', '[source: readout 2026-12-03]']).status, 0)
  assert.match(f.read('delivery.md'), /\n\| 2026-12-03 \| retry slice \|/)
  assert.match(f.run(['status', '--current']).stdout, /conflicting withdrawal/)
})

test('fde log person never rewrites or splits a <private> block', t => {
  const f = fixture(t)
  const opened = [
    '# Stakeholders', '',
    '| Who | Role | Signal | Last evidence | Notes |',
    '|---|---|---|---|---|',
    '| Mara Lin | Sponsor | green | kickoff 2026-12-10 | <private>',
    'HiddenHealthNote', '</private> |', '',
  ].join('\n')
  fs.writeFileSync(path.join(f.eng, 'stakeholders.md'), opened)
  const upd = f.run(['log', 'person', 'Mara Lin|Sponsor|red|call 2026-12-13|budget cut'])
  assert.equal(upd.status, 1); assert.match(upd.stderr, /by hand/)
  const add = f.run(['log', 'person', 'Mei Chen|Ops lead|amber|call 2026-12-12|'])
  assert.equal(add.status, 1)
  assert.equal(f.read('stakeholders.md'), opened)
  const sealed = '<private>\n| Who | Role | Signal | Last evidence | Notes |\n|---|---|---|---|---|\n| Hidden Person | Board | red | x | HiddenBoardNote |\n</private>\n'
  fs.writeFileSync(path.join(f.eng, 'stakeholders.md'), `# Stakeholders\n\n${sealed}\n## Signal history\n`)
  assert.equal(f.run(['log', 'person', 'Hidden Person|Board|amber|call 2026-12-12|']).status, 0)
  const after = f.read('stakeholders.md')
  assert.ok(after.includes(sealed))
  assert.match(after, /<\/private>\n[\s\S]*\| Hidden Person \| Board \| amber \|/)
})

test('fde log person and accept refuse <private> input and never echo rejected input', t => {
  const f = fixture(t)
  const p = f.run(['log', 'person', '<private>ZetaSecretName</private>|Sponsor|green||'])
  assert.equal(p.status, 1); assert.doesNotMatch(p.stdout + p.stderr, /ZetaSecretName/)
  assert.doesNotMatch(f.read('stakeholders.md'), /ZetaSecretName/)
  assert.equal(f.run(['log', 'delivery', 'retry slice | cost-save | 20% | 18% | pending | run log [source: ci 2026-12-14] | revert']).status, 0)
  const a = f.run(['log', 'accept', 'retry slice', '<private>ZetaSigner</private>, 2026-12-14'])
  assert.equal(a.status, 1); assert.doesNotMatch(a.stdout + a.stderr, /ZetaSigner/)
  const role = f.run(['log', 'accept', 'retry slice', 'Finance team ZetaTeam, 2026-12-14'])
  assert.equal(role.status, 1); assert.doesNotMatch(role.stderr, /ZetaTeam/)
  const slice = f.run(['log', 'accept', 'ZetaSlice', 'Priya Okafor, 2026-12-14'])
  assert.equal(slice.status, 1); assert.doesNotMatch(slice.stderr, /ZetaSlice/)
  const risk = f.run(['log', 'risk', '--retire', 'ZetaRisk'])
  assert.equal(risk.status, 1); assert.doesNotMatch(risk.stderr, /ZetaRisk/)
})

test('fde log accept without a source does not carry the old source into the acceptance', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'retry slice | cost-save | 20% fewer | 18% fewer | pending | run log [source: ci run 2026-12-14] | revert flag']).status, 0)
  const out = f.run(['log', 'accept', 'retry slice', 'Dana Okafor'])
  assert.equal(out.status, 0, out.stderr)
  const last = f.read('delivery.md').split('\n').find(l => /\| Dana Okafor \d{4}-\d{2}-\d{2} \|/.test(l))
  assert.ok(last)
  assert.doesNotMatch(last, /\[source:/)
  assert.doesNotMatch(f.run(['status']).stdout, /accepted by Dana Okafor/)
  assert.match(out.stdout, /no source/)
})

test('a debrief can make an old plain note the next action', t => {
  const f = fixture(t)
  const first = path.join(f.cwd, 'first.md')
  fs.writeFileSync(first, 'next: Send the export spec to Mei\nCheck the nightly export job with Mara\n')
  assert.equal(f.run(['debrief', first, '--date', '2026-12-01']).status, 0)
  assert.match(f.read('context.md'), /- Check the nightly export job with Mara/)
  const second = path.join(f.cwd, 'second.md')
  fs.writeFileSync(second, 'next: Check the nightly export job with Mara\n')
  assert.equal(f.run(['debrief', second, '--date', '2026-12-08']).status, 0)
  assert.match(f.read('context.md'), /## Next action\n\n- Check the nightly export job with Mara/)
})

test('replaying an old debrief does not reopen a retired risk or restore an earlier next action', t => {
  const f = fixture(t)
  const first = path.join(f.cwd, 'first.md')
  fs.writeFileSync(first, 'risk: ZetaVendor rate limit unknown\nnext: Send the export spec to Mei\n')
  assert.equal(f.run(['debrief', first, '--date', '2026-12-01']).status, 0)
  assert.equal(f.run(['log', 'risk', '--retire', 'ZetaVendor']).status, 0)
  const second = path.join(f.cwd, 'second.md')
  fs.writeFileSync(second, 'next: Book the go-live review with Mara\n')
  assert.equal(f.run(['debrief', second, '--date', '2026-12-08']).status, 0)
  const replay = f.run(['debrief', first, '--date', '2026-12-01'])
  assert.equal(replay.status, 0, replay.stderr)
  const risks = f.read('risks.md')
  const retiredAt = risks.search(/^## Retired/m)
  assert.ok(retiredAt > 0)
  assert.doesNotMatch(risks.slice(0, retiredAt), /ZetaVendor/)
  assert.match(f.read('context.md'), /## Next action\n\n- Book the go-live review with Mara/)
})

test('fde log delivery writes cells under the ledger column names', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), [
    '# Delivery log', '', '## Value ledger', '',
    '| Slice | Date | Promised | Measured | Accepted by | Evidence | Bucket | Rollback |',
    '|---|---|---|---|---|---|---|---|',
    '| old slice | 2026-12-01 | 5% | 4% | Mei Chen 2026-12-02 | log [source: ci 2026-12-02] | cost-save | off |', '',
  ].join('\n'))
  const out = f.run(['log', 'delivery', 'retry slice | cost-save | 20% fewer | 18% fewer | Priya Okafor 2026-12-10 | run log [source: ci 2026-12-10] | revert flag'])
  assert.equal(out.status, 0, out.stderr)
  assert.match(f.read('delivery.md'), /\n\| retry slice \| \d{4}-\d{2}-\d{2} \| 20% fewer \| 18% fewer \| Priya Okafor 2026-12-10 \| run log \[source: ci 2026-12-10\] \| cost-save \| revert flag \|\n/)
  assert.match(f.run(['status']).stdout, /retry slice: 20% fewer → 18% fewer · accepted by Priya Okafor/)
})

test('fde log risk --retire retires a risk written as a table row', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'risks.md'), [
    '# Risk register', '',
    '| Risk | Status | Owner | Mitigation |',
    '|------|--------|-------|------------|',
    '| ZetaTable vendor rate limit | open | Mei Chen | ask vendor |',
    '| Other risk stays | open | Mara Lin | watch |', '',
  ].join('\n'))
  const before = f.read('risks.md')
  const out = f.run(['log', 'risk', '--retire', 'ZetaTable', '--reason', 'vendor confirmed 600 rpm', '--owner', 'Mei Chen'])
  assert.equal(out.status, 0, out.stderr)
  const after = f.read('risks.md')
  assert.doesNotMatch(after.split(/^## Retired/m)[0], /ZetaTable/)
  assert.match(after, /\| Other risk stays \| open \|/)
  assert.match(after, /## Retired\n[\s\S]*- \[\d{4}-\d{2}-\d{2}\] \(retired\) ZetaTable vendor rate limit \| Mei Chen \| ask vendor \[reason: vendor confirmed 600 rpm\] \[owner: Mei Chen\]/)
  assert.match(f.run(['log', 'phase', 'close']).stderr, /close with 1 open risk/)
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.equal(f.read('risks.md'), before)
})

test('fde log phase ship refuses while the latest eval verdict is NO-SHIP', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'evals.md'), '# Evals\n\n**Verdict:** NO-SHIP\n')
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /latest eval verdict in evals\.md is NO-SHIP/)
  const forced = f.run(['log', 'phase', 'ship', '--force'])
  assert.equal(forced.status, 0, forced.stderr)
  assert.match(f.read('context.md'), /\*\*Phase:\*\* ship/)
})

test('close checks unrevoked access, empty ship receipts and an untested kill switch', t => {
  const f = fixture(t)
  const hints = f.run(['log', 'phase', 'close'])
  assert.match(hints.stdout, /no handoff\.md/)
  assert.match(hints.stdout, /no runbook\.md/)
  assert.doesNotMatch(hints.stderr, /unrevoked|Ship receipts|kill switch/)
  assert.equal(f.run(['log', 'phase', 'ship', '--force']).status, 0)
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), '# Handoff\n\n## Access\n\n| Grant | Who revokes | Status |\n|---|---|---|\n| Prod API key | Mei Chen | open |\n| Read-only DB account | Mei Chen | revoked 2026-12-12 |\n')
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch drill: untested\n- Restore drill: rehearsed by Mei Chen on 2026-12-10\n')
  const out = f.run(['log', 'phase', 'close'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /1 access or grant row\(s\) in handoff\.md still open/)
  assert.match(out.stderr, /Ship receipts table in delivery\.md is empty/)
  assert.match(out.stderr, /runbook\.md has 1 kill switch or rollback drill line\(s\) [^\n]*no passed (?:rollback|kill switch) drill on record/)
  assert.equal(f.run(['log', 'phase', 'close', '--force']).status, 0)
})

test('fde log delivery maps by header in a legacy ledger with no Date column', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), [
    '# Delivery log', '', '## Value ledger', '',
    '| Slice | Bucket | Promised | Measured | Accepted by | Evidence | Rollback |',
    '|---|---|---|---|---|---|---|',
    '| old slice | cost-save | 5% | 4% | Mei Chen 2026-12-02 | log [source: ci 2026-12-02] | off |', '',
  ].join('\n'))
  assert.equal(f.run(['log', 'delivery', 'retry slice | cost-save | 20% fewer | 18% fewer | Priya Okafor 2026-12-10 | run log [source: ci 2026-12-10] | revert flag']).status, 0)
  assert.match(f.read('delivery.md'), /\n\| retry slice \| cost-save \| 20% fewer \| 18% fewer \| Priya Okafor 2026-12-10 \| run log \[source: ci 2026-12-10\] \| revert flag \|\n/)
})

test('close reads access rows under ## Access and ignores a task to give the receiving team access', t => {
  const f = fixture(t)
  const tasks = '## Open items\n\n| Item | Status |\n|---|---|\n| Give the receiving team access to the dashboard | open |\n'
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), `# Handoff\n\n${tasks}`)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /access or grant row/)
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), `# Handoff\n\n## Access\n\n| System | Holder | Status |\n|---|---|---|\n| Snowflake service user | FDE | active |\n| Give the receiving team access to Grafana | Mei Chen | open |\n\n${tasks}`)
  assert.match(f.run(['log', 'phase', 'close']).stderr, /1 access or grant row\(s\) in handoff\.md still open/)
})

test('fde log risk --retire refuses a line that opens or sits inside a comment or private block', t => {
  const f = fixture(t)
  const md = [
    '# Risk register', '',
    '- [2026-12-01] ZetaHidden vendor limit <!-- internal note',
    'HiddenCommentDetail',
    '-->',
    '<private>',
    '- [2026-12-01] ZetaSealed board concern',
    '</private>', '',
  ].join('\n')
  fs.writeFileSync(path.join(f.eng, 'risks.md'), md)
  for (const needle of ['ZetaHidden', 'ZetaSealed']) {
    const out = f.run(['log', 'risk', '--retire', needle])
    assert.equal(out.status, 1)
    assert.match(out.stderr, /by hand/)
    assert.equal(f.read('risks.md'), md)
  }
})

test('a replay does not reopen a retired sourced risk', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'date: 2026-11-10\nrisk: ZetaReuse invoice numbers that two carriers reuse each year. [source: discovery notes, 2026-11-10]\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.equal(f.run(['log', 'risk', '--retire', 'reuse each year', '--reason', 'dedupe key changed', '--owner', 'Pell Arquette']).status, 0)
  const smart = f.run(['debrief', '--smart', notes])
  assert.equal(smart.status, 0, smart.stderr)
  assert.match(smart.stdout, /REPLAY WARNING/)
  f.run(['debrief', '--apply'])
  f.run(['debrief', notes])
  assert.doesNotMatch(f.read('risks.md').split(/^## Retired/m)[0], /ZetaReuse/)
})

test('an older signal for the same person is kept as history and never becomes current', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'contact', 'Mara Lin worried about budget', '--signal', 'red']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'date: 2026-11-12\ncontact: Mara Lin liked the demo [signal:green] [source: demo call, 2026-11-12]\n')
  const out = f.run(['debrief', notes])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, /older than the current signal; kept as history/)
  assert.match(f.read('stakeholders.md'), /\[2026-11-12\][^\n]*\[signal:green\][^\n]*Mara Lin liked the demo/)
  assert.match(f.run(['status']).stdout, /\[RED +\] acme/)
})

test('an older signal for a different person with the same first name is still recorded', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'contact', 'Mara Lin worried about budget', '--signal', 'red']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'date: 2026-11-12\ncontact: Mara Okafor liked the demo [signal:green] [source: demo call, 2026-11-12]\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.match(f.read('stakeholders.md'), /\[signal:green\][^\n]*Mara Okafor liked the demo/)
  assert.equal(f.run(['log', 'contact', 'Mara Okafor asked for the export', '--signal', 'amber']).status, 0)
  const bare = path.join(f.cwd, 'bare.md')
  fs.writeFileSync(bare, 'date: 2026-11-13\ncontact: Mara approved the scope [signal:green] [source: call, 2026-11-13]\n')
  assert.equal(f.run(['debrief', bare]).status, 0)
  assert.match(f.read('stakeholders.md'), /\[signal:green\][^\n]*Mara approved the scope/)
})

test('close keeps an access row open when its status says active beside a past revocation', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), '# Handoff\n\n## Access\n\n| Grant | Who revokes | Status |\n|---|---|---|\n| Prod API key | Mei Chen | Active (revoked 2026-11-01, then granted again) |\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /1 access or grant row\(s\) in handoff\.md still open/)
})

test('close accepts a passing rollback drill report in the rollback.md format', t => {
  const f = fixture(t)
  const report = result => [
    '# Runbook', '',
    '## Rollback drill - 2026-12-10',
    'Change: nightly invoice match v2',
    'Environment: staging',
    'Rollback method: feature flag off, then code revert',
    'Time to rollback: 2:40',
    `Result: ${result}`, '',
    'What worked:',
    '- Code revert completed in 45s',
    '- Feature flag disabled correctly', '',
    "What didn't:",
    '- Cache took 3 minutes to invalidate (stale data served)', '',
    'Actions before production deploy:',
    '- [ ] Add cache-bust step to rollback procedure', '',
  ].join('\n')
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), report('PASS'))
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), report('FAIL'))
  assert.match(f.run(['log', 'phase', 'close']).stderr, /runbook\.md has 1 kill switch or rollback drill line\(s\)/)
})

test('a date: line under a heading sets the meeting date', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, '# Steering call\ndate: 2026-11-20\ndecision: Use the nightly batch ZetaBatch\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.match(f.read('decisions.md'), /- \[2026-11-20\][^\n]*ZetaBatch/)
})

test('a debrief applied again after fde log --undo sets its next action', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'next: Book the go-live review with Mara\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.doesNotMatch(f.read('context.md'), /Book the go-live review/)
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.match(f.read('context.md'), /## Next action\n\n- Book the go-live review with Mara/)
})

test('close treats an access row as open unless it says revoked with a date or evidence', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), [
    '# Handoff', '', '## Access', '',
    '| Grant | Who revokes | Status |', '|---|---|---|',
    '| Prod API key | Mei Chen | revocation requested 2026-12-14 |',
    '| Snowflake user | Mei Chen | still active |',
    '| Slack app | Mei Chen | awaiting revocation |',
    '| Jira token | Mei Chen | still open |',
    '| Read-only DB account | Mei Chen | revoked 2026-12-12 |',
    '| Give the receiving team access to Grafana | Mei Chen | open |', '',
  ].join('\n'))
  assert.match(f.run(['log', 'phase', 'close']).stderr, /4 access or grant row\(s\) in handoff\.md still open/)
})

test('close blocks a kill switch or rollback drill line unless it says tested with a date', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), [
    '# Runbook', '',
    '- Rollback drill: rehearsed by Mei Chen on 2026-12-10: PASS',
    '- Kill switch drill: not verified',
    '- Rollback drill: pending',
    '- Kill switch status: TBD',
    '- Rollback drill:',
    '- Rollback drill: not run',
    '- Kill switch drill: unknown',
    '- Rollback: flip the feature flag off', '',
  ].join('\n'))
  // The latest kill switch status and the latest rollback status count once
  // each (by position: not every line has a date); with no passed rollback
  // drill as the latest, the plain rollback line blocks too.
  assert.match(f.run(['log', 'phase', 'close']).stderr, /runbook\.md has 3 kill switch or rollback drill line\(s\)/)
})

test('status marks an older ledger row superseded when a later row exists for the slice', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'retry slice | cost-save | 20% fewer | 18% fewer | pending | run log [source: ci 2026-12-14] | revert']).status, 0)
  assert.equal(f.run(['log', 'accept', 'retry slice', 'Priya Okafor, 2026-12-14', '[source: readout 2026-12-14]']).status, 0)
  const out = f.run(['status', '--current']).stdout
  assert.match(out, /retry slice: 20% fewer → 18% fewer · superseded by a later row/)
  assert.doesNotMatch(out, /claimed, not yet accepted/)
})

test('an overdue "Also raised as next" line is reported', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'next: Send the export spec to Mei by 2026-12-01\nnext: Book the go-live review with Mara by 2099-01-01\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.match(f.read('context.md'), /Also raised as next: Send the export spec to Mei by 2026-12-01/)
  assert.match(f.run(['status', '--current']).stdout, /also raised as next: 1 overdue \(due 2026-12-01\)/)
  assert.match(f.run(['resume']).stdout, /also raised as next: 1 OVERDUE/)
})

test('fde log person logs a signal change, keeps the stored spelling and needs three fields', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'stakeholders.md'), '# Stakeholders\n\n| Who | Role | Signal | Last evidence | Notes |\n|---|---|---|---|---|\n| Mara Lin | Sponsor | green | kickoff | |\n\n## Signal history\n')
  const short = f.run(['log', 'person', 'Mara Lin|Sponsor'])
  assert.equal(short.status, 1); assert.match(short.stderr, /need at least Who\|Role\|Signal/)
  assert.equal(f.run(['log', 'person', 'mara lin|Sponsor|red|call 2026-12-13|budget cut']).status, 0)
  const md = f.read('stakeholders.md')
  assert.match(md, /\| Mara Lin \| Sponsor \| red \| call 2026-12-13 \| budget cut \|/)
  assert.doesNotMatch(md, /\| mara lin \|/)
  assert.match(md, /## Signal history\n[\s\S]*\[signal:red\] Mara Lin: signal green -> red/)
  assert.match(f.read('.signal-ledger'), /\[signal:red\] Mara Lin: signal green -> red/)
})

test('a second signer prints the signer on record', t => {
  const f = fixture(t)
  const n1 = path.join(f.cwd, 'n1.md'), n2 = path.join(f.cwd, 'n2.md')
  fs.writeFileSync(n1, 'signer: Mara Lin signs off [source: kickoff, 2026-12-01]\n')
  fs.writeFileSync(n2, 'signer: Dana Okafor signs off [source: steering, 2026-12-10]\n')
  assert.equal(f.run(['debrief', n1]).status, 0)
  const out = f.run(['debrief', n2])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, /signer: Mara Lin stays the signer on record; Dana Okafor added as also named/)
})

test('the graph keeps both sources when a line has two source tags', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'Use the nightly batch [source: kickoff, 2026-12-01] [source: steering, 2026-12-08]']).status, 0)
  const out = f.run(['graph', '--json']).stdout
  assert.match(out, /kickoff, 2026-12-01/)
  assert.match(out, /steering, 2026-12-08/)
})

test('debrief warns when --date and a date: line differ', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'date: 2026-11-20\ndecision: Use the nightly batch ZetaWarn\n')
  const out = f.run(['debrief', notes, '--date', '2026-11-21'])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stderr, /the notes date differs from --date 2026-11-21/)
  assert.doesNotMatch(out.stderr, /2026-11-20/)
})

test('the --date warning never prints a notes date sealed in a private block', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, '---\n<private>\ndate: 2026-11-19\n---\nsealed note\n</private>\ndecision: Use the nightly batch ZetaSealed\n')
  const out = f.run(['debrief', notes, '--date', '2026-11-21'])
  assert.equal(out.status, 0, out.stderr)
  assert.doesNotMatch(out.stdout + out.stderr, /2026-11-19/)
})

test('fde log decision and contact take --date', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'Use the nightly batch ZetaDated', '--date', '2026-11-20']).status, 0)
  assert.match(f.read('decisions.md'), /- \[2026-11-20\][^\n]*ZetaDated/)
  assert.equal(f.run(['log', 'contact', 'Mara Lin liked the demo', '--signal', 'green', '--date', '2026-11-21']).status, 0)
  assert.match(f.read('stakeholders.md'), /- \[2026-11-21\][^\n]*Mara Lin liked the demo/)
  assert.equal(f.run(['log', 'decision', 'x', '--date', '2999-01-01']).status, 1)
})

test('fde log phase ship refuses with AI in scope and no eval receipt', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'brief.md'), '# Brief\n\nAn AI model classifies carrier invoices before payment.\n')
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /AI in scope but no eval receipt/)
  assert.equal(f.run(['log', 'phase', 'ship', '--force']).status, 0)
})

test('a sourced accept keeps the earlier measurement source', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'retry slice | cost-save | 20% fewer | 18% fewer | pending | run log [source: ci run 2026-12-14] | revert']).status, 0)
  assert.equal(f.run(['log', 'accept', 'retry slice', 'Priya Okafor, 2026-12-14', '[source: readout 2026-12-14]']).status, 0)
  const row = f.read('delivery.md').split('\n').find(l => /Priya Okafor 2026-12-14/.test(l))
  assert.match(row, /\[source: readout 2026-12-14\] run log \[source: ci run 2026-12-14\]/)
  assert.equal(f.run(['log', 'accept', 'retry slice', 'Dana Okafor, 2026-12-15', '[source: steering 2026-12-15]']).status, 0)
  const again = f.read('delivery.md').split('\n').find(l => /Dana Okafor 2026-12-15/.test(l))
  assert.doesNotMatch(again, /readout 2026-12-14/)
})

test('a sourced accept puts the acceptance source first, so the first tag is the acceptance evidence', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'export slice | cost-save | 10 min | 6 min | pending | [source: ci run 2026-12-02] | revert']).status, 0)
  assert.equal(f.run(['log', 'accept', 'export slice', 'Priya Okafor, 2026-12-14', '[source: readout 2026-12-14]']).status, 0)
  const row = f.read('delivery.md').split('\n').find(l => /Priya Okafor 2026-12-14/.test(l))
  const { sourceReference } = require('../bin/lib/provenance')
  assert.match(sourceReference(row), /readout 2026-12-14/)
  assert.match(row, /\[source: ci run 2026-12-02\]/)
})

test('fde log phase ship does not refuse when success.md lists AI as out of scope', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'success.md'), '# Success\n\n**Explicitly out of scope:** an AI chatbot for carrier questions.\n\nOut of scope: the AI triage assistant.\n\n**Non-goals:**\n- an AI model for invoice coding\n\n## Non-goals\n\nThe AI drafts replies is a later phase.\n')
  const out = f.run(['log', 'phase', 'ship'])
  assert.doesNotMatch(out.stderr, /no eval receipt/)
  assert.equal(out.status, 0, out.stderr)
})

test('two stakeholders who share a first name keep separate signals', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'stakeholders.md'), '# Stakeholders\n\n| Who | Role | Signal | Last evidence | Notes |\n|---|---|---|---|---|\n| Mara Lin | Sponsor | green | kickoff | |\n| Mara Okafor | Ops lead | green | kickoff | |\n\n## Signal history\n')
  assert.equal(f.run(['log', 'person', 'Mara Okafor|Ops lead|red|call 2026-12-13|blocks the rollout']).status, 0)
  assert.equal(f.run(['log', 'person', 'Mara Lin|Sponsor|amber|call 2026-12-13|budget question']).status, 0)
  assert.equal(f.run(['log', 'person', 'Mara Lin|Sponsor|green|call 2026-12-14|budget approved']).status, 0)
  const out = f.run(['status', '--current']).stdout
  assert.match(out, /RED/)
  assert.match(out, /Mara Okafor/)
})

test('undo after a phase change takes back only the phase, never the older decision', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'Use nightly batch ZetaUndo [source: Ana Ruiz, 2026-12-10]']).status, 0)
  assert.equal(f.run(['log', 'phase', 'discover']).status, 0)
  const undo = f.run(['log', '--undo'])
  assert.equal(undo.status, 0, undo.stderr)
  assert.match(f.read('decisions.md'), /ZetaUndo/)
  assert.doesNotMatch(f.read('context.md'), /\*\*Phase:\*\* discover/)
  const again = f.run(['log', '--undo'])
  assert.equal(again.status, 0, again.stderr)
  assert.doesNotMatch(f.read('decisions.md'), /ZetaUndo/)
})

test('undo refuses when the latest change is one it does not cover', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'Use nightly batch ZetaBarrier [source: Ana Ruiz, 2026-12-10]']).status, 0)
  assert.equal(f.run(['owner', 'set', 'dana@example.com', 'Dana', 'Fde']).status, 0)
  const undo = f.run(['log', '--undo'])
  assert.equal(undo.status, 1)
  assert.match(undo.stderr, /the latest change \(owner set\) cannot be undone with fde log --undo; nothing changed/)
  assert.match(f.read('decisions.md'), /ZetaBarrier/)
})

test('undo refuses when a memory commit landed after the latest undo record', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'Use nightly batch ZetaHandCommit [source: Ana Ruiz, 2026-12-10]']).status, 0)
  fs.appendFileSync(path.join(f.eng, 'context.md'), '\nhand note ZetaHand\n')
  const commit = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'hand edit'], { cwd: f.eng })
  assert.equal(commit.status, 0)
  const undo = f.run(['log', '--undo'])
  assert.equal(undo.status, 1)
  assert.match(undo.stderr, /the latest change \(hand edit\) cannot be undone with fde log --undo; nothing changed/)
  assert.match(f.read('decisions.md'), /ZetaHandCommit/)
})

test('close refuses while a value bucket has no accepted row, and with no ledger rows', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'success.md'), '# Success\n\n**Primary value bucket:** cost-save\n')
  const empty = f.run(['log', 'phase', 'close'])
  assert.equal(empty.status, 1)
  assert.match(empty.stderr, /value ledger in delivery\.md has no rows/)
  assert.equal(f.run(['log', 'delivery', 'retry slice | cost-save | 20% fewer | pending | pending | pending | revert']).status, 0)
  const pending = f.run(['log', 'phase', 'close'])
  assert.equal(pending.status, 1)
  assert.match(pending.stderr, /1 value bucket\(s\) in the delivery\.md ledger have no accepted row \(cost-save\)/)
  assert.equal(f.run(['log', 'phase', 'close', '--force']).status, 0)
})

test('close blocks a kill switch line with no status and a plain rollback line with no passed drill', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch: set feature flag triage_ai off\n- Rollback: redeploy the previous image\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /runbook\.md has 2 kill switch or rollback drill line\(s\)/)
  // A kill switch rehearsal does not cover rollback: it covers only what it names.
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch: set feature flag triage_ai off, rehearsed by Mei Chen on 2026-12-10: PASS\n- Rollback: redeploy the previous image\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /\("Rollback: redeploy the previous image"\)/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch: set feature flag triage_ai off, rehearsed by Mei Chen on 2026-12-10: PASS\n- Rollback: redeploy the previous image\n- Rollback: rehearsed by Mei Chen on 2026-12-10: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
})

test('ship refuses a SHIP verdict with critical fails or a score under its threshold', t => {
  const f = fixture(t)
  const pack = (golden, crit) => fs.writeFileSync(path.join(f.eng, 'evals.md'), `# Evals\n\n## Pass / fail (this ship)\n- **Golden:** ${golden}\n- **Critical fails:** ${crit}\n- **Verdict:** SHIP\n`)
  pack('20/20 pass (threshold: 18/20)', 1)
  const crit = f.run(['log', 'phase', 'ship'])
  assert.equal(crit.status, 1)
  assert.match(crit.stderr, /eval receipt shows 1 critical fail\(s\) \("Critical fails: 1"\) under a SHIP verdict/)
  pack('15/20 pass (threshold: 90%)', 0)
  const low = f.run(['log', 'phase', 'ship'])
  assert.equal(low.status, 1)
  assert.match(low.stderr, /a score of 15\/20 below the stated threshold \(90%\)/)
  pack('19/20 pass (threshold: 90%)', 0)
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
})

test('a retired risk in the notes is listed in the REPLAY WARNING and a plain apply succeeds', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'risk', 'Carrier API rate limit may stall the sync [source: Ana Ruiz, 2026-12-10]']).status, 0)
  assert.equal(f.run(['log', 'risk', '--retire', 'Carrier API rate limit', '--reason', 'limit raised']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'risk: Carrier API rate limit may stall the sync [source: Ana Ruiz, 2026-12-10]\ndecision: Use the nightly batch ZetaReplay [source: Ana Ruiz, 2026-12-11]\n')
  const smart = f.run(['debrief', '--smart', notes])
  assert.equal(smart.status, 0, smart.stderr)
  assert.match(smart.stdout, /REPLAY WARNING:[^\n]*retired risk[\s\S]*- Carrier API rate limit may stall the sync/)
  const apply = f.run(['debrief', '--apply'])
  assert.equal(apply.status, 0, apply.stderr)
  assert.match(f.read('decisions.md'), /ZetaReplay/)
  assert.equal(f.read('risks.md').split('Carrier API rate limit').length - 1, 1)
})

test('a plain apply of notes with a retired risk skips it without --allow-replay', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'risk', 'Carrier API rate limit may stall the sync [source: Ana Ruiz, 2026-12-10]']).status, 0)
  assert.equal(f.run(['log', 'risk', '--retire', 'Carrier API rate limit', '--reason', 'limit raised']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'risk: Carrier API rate limit may stall the sync [source: Ana Ruiz, 2026-12-10]\ndecision: Use the nightly batch ZetaPlain [source: Ana Ruiz, 2026-12-11]\n')
  const out = f.run(['debrief', notes])
  assert.equal(out.status, 0, out.stderr)
  assert.match(f.read('decisions.md'), /ZetaPlain/)
  assert.equal(f.read('risks.md').split('Carrier API rate limit').length - 1, 1)
})

test('doctor does not call two different full names with one first name the same person', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'Use the nightly batch [source: kickoff, 2026-12-01]']).status, 0)
  const table = rows => fs.writeFileSync(path.join(f.eng, 'stakeholders.md'), `# Stakeholders\n\n| Who | Role | Signal | Last evidence | Notes |\n|---|---|---|---|---|\n${rows}\n\n## Signal history\n`)
  table('| Marek Oduya | Sponsor | green | kickoff | |\n| Marek Lindqvist | Ops lead | green | kickoff | |')
  const two = f.run(['doctor'])
  assert.doesNotMatch(two.stdout + two.stderr, /same person/)
  table('| Marek Oduya | Sponsor | green | kickoff | |\n| Marek O. | Sponsor | green | kickoff | |')
  const alias = f.run(['doctor'])
  assert.match(alias.stdout + alias.stderr, /same person/)
})

test('defend does not list a superseded row as a claim', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'retry slice | cost-save | 20% fewer | 18% fewer | pending | run log [source: ci 2026-12-14] | revert']).status, 0)
  assert.equal(f.run(['log', 'accept', 'retry slice', 'Priya Okafor, 2026-12-14', '[source: readout 2026-12-14]']).status, 0)
  const out = f.run(['defend']).stdout
  const claims = out.split('## CLAIMS and unmeasured promises')[1].split('\n## ')[0]
  assert.doesNotMatch(claims, /retry slice/)
  assert.match(out, /## Superseded value rows[\s\S]*retry slice[^\n]*\[superseded\]/)
})

test('close reads the runbook sections of handoff.md', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), '# Handoff\n\n## Runbook\n\n- Kill switch drill: untested\n')
  const out = f.run(['log', 'phase', 'close'])
  assert.match(out.stderr, /handoff\.md has 1 kill switch or rollback drill line\(s\)/)
  assert.doesNotMatch(out.stdout, /no runbook\.md/)
})

test('a hook preserve after a write does not block undo of that write', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'Use nightly batch ZetaPreserve [source: Ana Ruiz, 2026-12-10]']).status, 0)
  assert.equal(f.run(['preserve']).status, 0)
  assert.match(f.read('context.md'), /fdeops context preserved/)
  const undo = f.run(['log', '--undo'])
  assert.equal(undo.status, 0, undo.stderr)
  assert.doesNotMatch(f.read('decisions.md'), /ZetaPreserve/)
})

test('a retired-risk line inside a private block is neither dropped nor printed', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'risk', 'Carrier API rate limit may stall the sync [source: Ana Ruiz, 2026-12-10]']).status, 0)
  assert.equal(f.run(['log', 'risk', '--retire', 'Carrier API rate limit', '--reason', 'limit raised']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, '<private>\nrisk: Carrier API rate limit may stall the sync [source: SealedSourceZeta, 2026-12-12]\n</private>\ndecision: Use the nightly batch ZetaSealedRisk [source: Ana Ruiz, 2026-12-11]\n')
  const smart = f.run(['debrief', '--smart', notes])
  assert.equal(smart.status, 0, smart.stderr)
  assert.doesNotMatch(smart.stdout + smart.stderr, /SealedSourceZeta/)
  assert.doesNotMatch(smart.stdout, /left out of the proposal/)
  assert.match(fs.readFileSync(path.join(f.eng, '.debrief-private'), 'utf8'), /SealedSourceZeta/)
})

test('ship reads a plain "Critical fails: 1" receipt line', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'evals.md'), '# Evals\n\nCritical fails: 1\n\n**Verdict:** SHIP\n')
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /eval receipt shows 1 critical fail\(s\)/)
})

test('a kill switch section with steps and no dated tested line blocks close', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n## Kill switch\n\n1. Open the flag console.\n2. Set triage_ai to off.\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /runbook\.md has 1 kill switch or rollback drill line\(s\)/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n## Kill switch\n\n1. Open the flag console.\n2. Set triage_ai to off.\n\nRehearsed by Mei Chen on 2026-12-10: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
})

test('a hook capture after a phase change never blocks undo of the phase', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'phase', 'discover']).status, 0)
  assert.equal(f.run(['preserve']).status, 0)
  assert.match(f.read('context.md'), /fdeops context preserved/)
  const undo = f.run(['log', '--undo'])
  assert.equal(undo.status, 0, undo.stderr)
  assert.doesNotMatch(f.read('context.md'), /\*\*Phase:\*\* discover/)
  assert.match(f.read('context.md'), /fdeops context preserved/)
})

test('a hook commit after a hand commit does not let undo cross the hand commit', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'Use nightly batch ZetaCross [source: Ana Ruiz, 2026-12-10]']).status, 0)
  fs.appendFileSync(path.join(f.eng, 'risks.md'), '\nhand note ZetaHandRisk\n')
  const commit = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'hand edit'], { cwd: f.eng })
  assert.equal(commit.status, 0)
  assert.equal(f.run(['preserve']).status, 0)
  const undo = f.run(['log', '--undo'])
  assert.equal(undo.status, 1)
  assert.match(undo.stderr, /cannot be undone with fde log --undo; nothing changed/)
  assert.match(f.read('decisions.md'), /ZetaCross/)
})

test('--allow-replay keeps a retired-risk line in the smart proposal', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'risk', 'Carrier API rate limit may stall the sync [source: Ana Ruiz, 2026-12-10]']).status, 0)
  assert.equal(f.run(['log', 'risk', '--retire', 'Carrier API rate limit', '--reason', 'limit raised']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'risk: Carrier API rate limit may stall the sync [source: Ana Ruiz, 2026-12-10]\n')
  assert.equal(f.run(['debrief', '--smart', notes, '--allow-replay']).status, 0)
  assert.match(fs.readFileSync(path.join(f.eng, '.debrief-propose'), 'utf8'), /Carrier API rate limit may stall the sync/)
})

test('a closing marker inside a comment never exposes a sealed retired risk', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'risk', 'Carrier API rate limit may stall the sync [source: Ana Ruiz, 2026-12-10]']).status, 0)
  assert.equal(f.run(['log', 'risk', '--retire', 'Carrier API rate limit', '--reason', 'limit raised']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, '<private>\n<!-- </private> -->\nrisk: Carrier API rate limit may stall the sync [source: SealedCommentZeta, 2026-12-12]\n</private>\ndecision: Use the nightly batch ZetaComment [source: Ana Ruiz, 2026-12-11]\n')
  const smart = f.run(['debrief', '--smart', notes])
  assert.equal(smart.status, 0, smart.stderr)
  assert.doesNotMatch(smart.stdout + smart.stderr, /SealedCommentZeta/)
})

test('ship reads critical fails and score wordings beyond the template', t => {
  const f = fixture(t)
  const receipt = body => fs.writeFileSync(path.join(f.eng, 'evals.md'), `# Evals\n\n## Pass / fail (this ship)\n${body}\n- **Verdict:** SHIP\n`)
  for (const body of ['- Critical failures - 2', '- 2 critical fails (G1, G7)', '| Field | Value |\n|---|---|\n| Critical fails | 2 |', '- **Critical fails (must be 0):** two']) {
    receipt(body)
    const out = f.run(['log', 'phase', 'ship'])
    assert.equal(out.status, 1, body)
    assert.match(out.stderr, /eval receipt shows 2 critical fail\(s\)/, body)
  }
  receipt('- Critical fails: 0\n- Score: 88% (threshold 90%)')
  const low = f.run(['log', 'phase', 'ship'])
  assert.equal(low.status, 1)
  assert.match(low.stderr, /a score of 88% below the stated threshold \(90%\)/)
  for (const body of ['- Regression set: 2 critical fails', '- Run 3 had 2 critical failures', '- 2 critical fails (G1, G7)\n- No critical fails in the held-out set']) {
    receipt(body)
    const out = f.run(['log', 'phase', 'ship'])
    assert.equal(out.status, 1, body)
    assert.match(out.stderr, /eval receipt shows 2 critical fail\(s\)/, body)
  }
  receipt('- Critical fails: see the run log')
  const unread = f.run(['log', 'phase', 'ship'])
  assert.equal(unread.status, 1)
  assert.match(unread.stderr, /cannot read the critical-fail count/)
  assert.equal(f.run(['log', 'phase', 'ship', '--force']).status, 0)
})

test('ship refuses a free-text SHIP receipt and passes the standard lines', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'evals.md'), '# Evals\n\n- No critical fails\n- Critical failures - none\n- Score: 95% (threshold 90%)\n- **Verdict:** SHIP\n')
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /eval receipt is not in the standard format/)
  fs.writeFileSync(path.join(f.eng, 'evals.md'), '# Evals\n\n- **Critical fails:** 0\n- **Golden:** 19/20 (threshold: 90%)\n- **Verdict:** SHIP\n')
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
})

test('close treats a negated tested or revoked status as not done', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch drill: verified: no, 2026-12-11\n- Rollback drill: tested? no (2026-12-11)\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /runbook\.md has 2 kill switch or rollback drill line\(s\)/)
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), '# Handoff\n\n## Access\n\n| Grant | Status |\n|---|---|\n| Prod API key | revoked: no, 2026-12-11 |\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /1 access or grant row\(s\) in handoff\.md still open/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch drill: verified - no regressions, 2026-12-10\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /runbook\.md has 1 kill switch or rollback drill line\(s\)/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch drill: rehearsed by Mei Chen on 2026-12-10: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
})

test('close does not count a future tested, revoked or accepted date', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch drill: tested 2999-03-01\n')
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), '# Handoff\n\n## Access\n\n| Grant | Status |\n|---|---|\n| Prod API key | revoked 2999-03-02 |\n')
  const out = f.run(['log', 'phase', 'close'])
  assert.match(out.stderr, /runbook\.md has 1 kill switch or rollback drill line\(s\)/)
  assert.match(out.stderr, /1 access or grant row\(s\) in handoff\.md still open/)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), '# Delivery\n\n## Value ledger\n\n| Date | Slice | Bucket | Promised | Measured | Accepted by | Evidence | Rollback |\n|---|---|---|---|---|---|---|---|\n| 2026-12-01 | retry slice | cost-save | 20% | 18% | Priya Okafor 2999-01-01 | [source: readout 2026-12-01] | revert |\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /value bucket\(s\) in the delivery\.md ledger have no accepted row/)
})

test('plan, ship and close refusals exit non-zero; warnings with --force exit 0', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'assumptions.md'), '# Assumptions\n\n| # | Assumption | Kind | Blast radius | How we test | Status | Evidence |\n|---|---|---|---|---|---|---|\n| A1 | Carrier API is stable | FACT | CRITICAL | load test | OPEN | |\n')
  for (const phase of ['plan', 'ship', 'close']) {
    const out = f.run(['log', 'phase', phase])
    assert.match(out.stderr, /refused/, phase)
    assert.notEqual(out.status, 0, phase)
  }
  const forced = f.run(['log', 'phase', 'plan', '--force'])
  assert.match(forced.stderr, /warning/)
  assert.equal(forced.status, 0)
})

test('a smart proposal leaves out source-backed lines already recorded, so a plain apply writes the new ones', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'Use the nightly batch ZetaDup [source: Ana Ruiz, 2026-12-10]']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'decision: Use the nightly batch ZetaDup [source: Ana Ruiz, 2026-12-10]\n<private>\ndecision: Use the nightly batch ZetaDup [source: Ana Ruiz, 2026-12-10]\n</private>\nnext: Send the export spec to Mei ZetaNewNext\n')
  const smart = f.run(['debrief', '--smart', notes])
  assert.equal(smart.status, 0, smart.stderr)
  const apply = f.run(['debrief', '--apply'])
  assert.equal(apply.status, 0, apply.stderr)
  assert.match(f.read('context.md'), /ZetaNewNext/)
  fs.writeFileSync(notes, 'decision: Use the nightly batch ZetaDup [source: Ana Ruiz, 2026-12-10]\nnext: Book the review ZetaNext2\n')
  const again = f.run(['debrief', '--smart', notes])
  assert.match(again.stdout, /1 source-backed line\(s\) already in the record were left out of the proposal/)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(f.read('context.md'), /ZetaNext2/)
  assert.equal(f.read('decisions.md').split('ZetaDup').length - 1, 1)
})

test('doctor gives no alias hint when a bare first name matches two full names', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'Use the nightly batch [source: kickoff, 2026-12-01]']).status, 0)
  fs.writeFileSync(path.join(f.eng, 'stakeholders.md'), '# Stakeholders\n\n| Who | Role | Signal | Last evidence | Notes |\n|---|---|---|---|---|\n| Odile Frank | Sponsor | green | kickoff | |\n| Odile Mbeki | Ops lead | green | kickoff | |\n| Odile | Ops | green | kickoff | |\n\n## Signal history\n')
  const out = f.run(['doctor'])
  assert.doesNotMatch(out.stdout + out.stderr, /same person/)
})

test('a signer with a role suffix on record is the same signer', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'success.md'), '# Success\n\n**Stakeholder who signs off:** Odile Frank, Director of Operations\n')
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'signer: Odile Frank\n')
  const out = f.run(['debrief', notes])
  assert.equal(out.status, 0, out.stderr)
  assert.doesNotMatch(out.stdout, /also named/)
  assert.doesNotMatch(f.read('success.md'), /also named/)
})

test('"<Name> signs off on ..." and "<Name> will sign off ..." name a signer', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'Priya Anand signs off on the pilot result.\n')
  const smart = f.run(['debrief', '--smart', notes, '--dry-run'])
  assert.doesNotMatch(smart.stdout, /named signer[^\n]*not detected/)
  assert.match(smart.stdout, /Priya Anand/)
  fs.writeFileSync(notes, 'Priya Anand will sign off on the rollout.\n')
  const will = f.run(['debrief', '--smart', notes, '--replace-proposal'])
  assert.doesNotMatch(will.stdout, /named signer[^\n]*not detected/)
  assert.match(will.stdout, /Priya Anand/)
  fs.writeFileSync(notes, 'Priya Anand will sign off once the pilot passes.\n')
  assert.doesNotMatch(f.run(['debrief', '--smart', notes, '--replace-proposal']).stdout, /named signer[^\n]*not detected/)
  fs.writeFileSync(notes, 'Priya Anand signs off on the budget.\n')
  assert.match(f.run(['debrief', '--smart', notes, '--replace-proposal']).stdout, /named signer[^\n]*not detected/)
})

test('doctor does not count a superseded pending row as an unmeasured outcome', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'retry slice | cost-save | 20% fewer | pending | pending | pending | revert']).status, 0)
  assert.equal(f.run(['log', 'delivery', 'retry slice | cost-save | 20% fewer | 18% fewer | pending | run log [source: ci 2026-12-14] | revert']).status, 0)
  assert.equal(f.run(['log', 'accept', 'retry slice', 'Priya Okafor, 2026-12-14', '[source: readout 2026-12-14]']).status, 0)
  fs.writeFileSync(path.join(f.eng, 'success.md'), '# Success\n\n**Stakeholder who signs off:** Priya Okafor\n')
  const out = f.run(['doctor'])
  assert.doesNotMatch(out.stdout, /do first:[^\n]*(?:not yet measured|missing evidence)/)
})

test('a signer line next to a TBD signer field does not call TBD the signer on record', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'success.md'), '# Success\n\n**Stakeholder who signs off:** TBD\n')
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'signer: Dana Okafor\n')
  const out = f.run(['debrief', notes])
  assert.equal(out.status, 0, out.stderr)
  assert.doesNotMatch(out.stdout, /TBD stays the signer/)
})

test('a repeated decision does not drop a new risk with the same sourced words', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'decision', 'Carrier API limit ZetaRoute [source: Ana Ruiz, 2026-12-10]']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'decision: Carrier API limit ZetaRoute [source: Ana Ruiz, 2026-12-10]\nrisk: Carrier API limit ZetaRoute [source: Ana Ruiz, 2026-12-10]\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0)
  const proposal = fs.readFileSync(path.join(f.eng, '.debrief-propose'), 'utf8')
  assert.match(proposal, /^risk: Carrier API limit ZetaRoute/m)
  assert.doesNotMatch(proposal, /^decision: Carrier API limit ZetaRoute/m)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(f.read('risks.md'), /ZetaRoute/)
})

test('critical fails with qualifier words and an unreadable label next to a zero both refuse', t => {
  const f = fixture(t)
  const receipt = body => fs.writeFileSync(path.join(f.eng, 'evals.md'), `# Evals\n\n${body}\n- **Verdict:** SHIP\n`)
  receipt('- Critical fails this run: 2')
  const two = f.run(['log', 'phase', 'ship'])
  assert.equal(two.status, 1)
  assert.match(two.stderr, /eval receipt shows 2 critical fail\(s\)/)
  receipt('- Critical fails this run: see log')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /cannot read the critical-fail count/)
  receipt('- Critical fails (held-out): 0\n- Critical fails overall: see the run log')
  const mixed = f.run(['log', 'phase', 'ship'])
  assert.equal(mixed.status, 1)
  assert.match(mixed.stderr, /cannot read the critical-fail count/)
})

test('a private opener split across lines keeps its retired risk sealed and unprinted', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'risk', 'Carrier API rate limit may stall the sync [source: Ana Ruiz, 2026-12-10]']).status, 0)
  assert.equal(f.run(['log', 'risk', '--retire', 'Carrier API rate limit', '--reason', 'limit raised']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  for (const opener of ['<\nprivate>', '<private\n>', '<private data-note="x">']) {
    fs.writeFileSync(notes, `${opener}\nrisk: Carrier API rate limit may stall the sync [source: SplitOpenerZeta, 2026-12-12]\n</private>\ndecision: Use the nightly batch ZetaSplit [source: Ana Ruiz, 2026-12-11]\n`)
    const smart = f.run(['debrief', '--smart', notes, '--replace-proposal'])
    assert.equal(smart.status, 0, smart.stderr)
    assert.doesNotMatch(smart.stdout + smart.stderr, /SplitOpenerZeta/, opener)
    assert.doesNotMatch(fs.readFileSync(path.join(f.eng, '.debrief-propose'), 'utf8'), /SplitOpenerZeta/, opener)
  }
})

test('an older person signal does not hide a newer red', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'contact', 'Pia Rook said the rollout is unwanted [source: call, 2026-12-13]', '--signal', 'red', '--date', '2026-12-13']).status, 0)
  const person = f.run(['log', 'person', 'Pia Rook|Ops lead|green|kickoff 2026-12-08|'])
  assert.equal(person.status, 0, person.stderr)
  assert.match(person.stdout, /older signal kept as history; red from 2026-12-13 stays current/)
  assert.match(f.read('stakeholders.md'), /- \[2026-12-08\] .*\[signal:green\] Pia Rook/)
  assert.match(f.read('stakeholders.md'), /\| Pia Rook \| Ops lead \| red \|/)
  for (const cmd of [['status', '--current'], ['doctor'], ['prep']]) {
    const out = f.run(cmd)
    assert.match(out.stdout, /\[RED\s*\]/, cmd.join(' '))
    assert.doesNotMatch(out.stdout, /\[GREEN\s*\]/, cmd.join(' '))
  }
})

test('a person signal takes its date from the evidence cell or --date', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'person', 'Ola Brandt|Sponsor|amber|call 2026-12-09|']).status, 0)
  assert.match(f.read('stakeholders.md'), /- \[2026-12-09\] .*\[signal:amber\] Ola Brandt: signal amber/)
  assert.equal(f.run(['log', 'person', 'Ola Brandt|Sponsor|green||', '--date', '2026-12-11']).status, 0)
  assert.match(f.read('stakeholders.md'), /- \[2026-12-11\] .*\[signal:green\] Ola Brandt: signal amber -> green/)
})

test('ship refuses a score below a target, bar or against-a threshold', t => {
  const f = fixture(t)
  const receipt = body => fs.writeFileSync(path.join(f.eng, 'evals.md'), `# Evals\n\n- Critical fails: 0\n${body}\n- **Verdict:** SHIP\n`)
  for (const [body, score] of [['- Pass rate 85% against a 90% threshold', '85%'], ['- Golden: 17/20 pass (target: 90%)', '17/20'], ['- Score 80% vs 90%', '80%'], ['- Pass rate 80% (minimum 90%)', '80%'], ['- Pass rate 16/20 (required: 18/20)', '16/20']]) {
    receipt(body)
    const out = f.run(['log', 'phase', 'ship'])
    assert.equal(out.status, 1, body)
    assert.match(out.stderr, new RegExp(`a score of ${score.replace('.', '\\.')} below the stated threshold`), body)
  }
  receipt('- Golden: 19/20 (threshold: 90%)\n- Score 92% vs 90% bar')
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
})

test('close does not pass a drill whose result failed or was partial', t => {
  const f = fixture(t)
  for (const line of ['- Kill switch: tested 2026-12-14 - result: FAIL', '- Kill switch: tested 2026-12-14 - FAILED', '- Rollback drill: drilled 2026-12-14, result PARTIAL', '- Kill switch drill: tested 2026-12-14, it did not stop the writes']) {
    fs.writeFileSync(path.join(f.eng, 'handoff.md'), `# Handoff\n\n## Runbook\n\n${line}\n`)
    assert.match(f.run(['log', 'phase', 'close']).stderr, /handoff\.md has 1 kill switch or rollback drill line\(s\)/, line)
  }
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), '# Handoff\n\n## Runbook\n\n- Kill switch: rehearsed by Mei Chen on 2026-12-14: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
})

test('a replayed sourced contact with a signal tag is not written again', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'k3.md')
  fs.writeFileSync(notes, 'contact: Pia Rook liked the demo [signal:green] [source: call, 2026-12-13]\ndecision: Use the nightly batch [source: call, 2026-12-13]\nnext: Send the spec to Pia\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.equal(f.run(['debrief', '--smart', notes, '--replace-proposal']).status, 0)
  const apply = f.run(['debrief', '--apply'])
  assert.equal(apply.status, 0, apply.stderr)
  const count = file => (f.read(file).match(/Pia Rook liked the demo/g) || []).length
  assert.equal(count('.signal-ledger'), 1)
  assert.equal(count('stakeholders.md'), 1)
  fs.writeFileSync(notes, 'contact: Pia Rook liked the demo [signal:amber] [source: call, 2026-12-14]\n')
  assert.equal(f.run(['debrief', '--smart', notes, '--replace-proposal']).status, 0)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(f.read('.signal-ledger'), /\[signal:amber\] Pia Rook liked the demo/)
})

test('close names the person on an acceptance that has no source', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), '# Delivery\n\n## Value ledger\n\n| Date | Slice | Promised | Measured | Bucket | Accepted by | Evidence |\n|---|---|---|---|---|---|---|\n| 2026-12-10 | Triage bot | 30% faster | 35% faster [source: dashboard, 2026-12-10] | cost-save |  | [source: dashboard, 2026-12-10] |\n')
  assert.equal(f.run(['log', 'accept', 'Triage bot', 'Ines Calloway, 2026-12-15']).status, 0)
  const out = f.run(['log', 'phase', 'close'])
  assert.match(out.stderr, /accepted by Ines Calloway but the acceptance has no source/)
  assert.doesNotMatch(out.stderr, /not accepted by anyone/)
})

test('an allow-replay preview says a retired risk will reopen', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'risk', 'Vendor API rate limit blocks the nightly batch [source: call, 2026-12-10]']).status, 0)
  assert.equal(f.run(['log', 'risk', '--retire', 'Vendor API rate limit blocks the nightly batch', '--reason', 'quota raised']).status, 0)
  const notes = path.join(f.cwd, 'k4.md')
  fs.writeFileSync(notes, 'risk: Vendor API rate limit blocks the nightly batch [source: call, 2026-12-10]\n')
  const preview = f.run(['debrief', '--smart', notes, '--allow-replay'])
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(preview.stdout, /will reopen: Vendor API rate limit blocks the nightly batch.*\(retired\)/)
  assert.doesNotMatch(preview.stdout, /skip: .*already retired/)
  assert.match(preview.stdout, /confirm: {2}fde debrief --apply --allow-replay/)
  assert.equal(f.run(['debrief', '--apply', '--allow-replay']).status, 0)
  assert.match(f.read('risks.md').split(/## Retired/)[0], /Vendor API rate limit blocks the nightly batch/)
})

test('ship compares the score with the highest stated bar', t => {
  const f = fixture(t)
  const receipt = body => fs.writeFileSync(path.join(f.eng, 'evals.md'), `# Evals\n\n- Critical fails: 0\n${body}\n- **Verdict:** SHIP\n`)
  for (const body of ['- Pass rate 87% (target: 85%, threshold: 90%)', '- Golden: 17/20 pass (target 80%) against a 90% threshold', '- Threshold: 90%\n- Pass rate 87% (target: 85%)', '- Threshold: 90%\n- Score: 87%']) {
    receipt(body)
    const out = f.run(['log', 'phase', 'ship'])
    assert.equal(out.status, 1, body)
    assert.match(out.stderr, /below the stated threshold \(90%\)/, body)
  }
  receipt('- Golden: 19/20 (threshold: 90%)\n- Latency target: 300ms\n- Pass rate 92% (target: 85%, threshold: 90%)')
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
})

test('a free-text drill PASS is untested; the standard rehearsed line passes', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), '# Handoff\n\n## Runbook\n\n- Kill switch: rehearsed by Mei Chen on 2026-12-14: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
  for (const line of ['- Kill switch: tested 2026-12-14 - result: PASS, did not lose any writes', '- Kill switch: tested 2026-12-14 - did not work', '- Rollback drill: tested 2026-12-14 - did not roll back', '- Rollback drill: tested 2026-12-14 - did not complete']) {
    fs.writeFileSync(path.join(f.eng, 'handoff.md'), `# Handoff\n\n## Runbook\n\n${line}\n`)
    assert.match(f.run(['log', 'phase', 'close']).stderr, /handoff\.md has 1 kill switch or rollback drill line\(s\)/, line)
  }
})

test('an older person signal keeps the current row evidence, role and notes', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'person', 'Pia Rook|Ops lead|red|call 2026-12-13: rollout unwanted|Escalate weekly']).status, 0)
  const back = f.run(['log', 'person', 'Pia Rook|Ops|green|kickoff 2026-12-08|Friendly'])
  assert.equal(back.status, 0, back.stderr)
  assert.match(back.stdout, /older signal kept as history; red from 2026-12-13 stays current/)
  const md = f.read('stakeholders.md')
  assert.match(md, /\| Pia Rook \| Ops lead \| red \| call 2026-12-13: rollout unwanted \| Escalate weekly \|/)
  assert.match(md, /- \[2026-12-08\] .*\[signal:green\] Pia Rook: signal green \(fde log person; older evidence: kickoff 2026-12-08\)/)
})

test('ship under SHIP passes only on the two standard receipt lines', t => {
  const f = fixture(t)
  const receipt = body => fs.writeFileSync(path.join(f.eng, 'evals.md'), `# Evals\n\n${body}\n- **Verdict:** SHIP\n`)
  const nonstandard = /eval receipt is not in the standard format; add 'Critical fails: N' and 'Golden: P\/T \(threshold: X\)' lines \(see eval-pack\.md\)/
  for (const body of ['- No critical fails\n- Score: 95% (threshold 90%)', '- Critical fails: none\n- Golden: 19/20 (threshold: 90%)', '- Critical fails: 0\n- Pass rate 95% against a 90% threshold', '- Critical fails: 0']) {
    receipt(body)
    const out = f.run(['log', 'phase', 'ship'])
    assert.equal(out.status, 1, body)
    assert.match(out.stderr, nonstandard, body)
  }
  receipt('- **Critical fails:** 0\n- **Golden:** 17/20 (threshold: 90%)')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /a score of 17\/20 below the stated threshold \(90%\)/)
  receipt('- Critical fails: 1\n- Golden: 20/20 (threshold: 18/20)')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /eval receipt shows 1 critical fail\(s\)/)
  receipt('- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n- Regression set: 2 critical fails')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /eval receipt shows 2 critical fail\(s\)/)
  for (const bar of ['90%', '18/20', '0.9', '18']) {
    receipt(`- **Critical fails:** 0\n- **Golden:** 19/20 (threshold: ${bar})`)
    const ok = f.run(['log', 'phase', 'ship'])
    assert.equal(ok.status, 0, `${bar}: ${ok.stderr}`)
    assert.equal(f.run(['log', 'phase', 'discover']).status, 0)
  }
  receipt('- Critical fails: 0')
  assert.equal(f.run(['log', 'phase', 'ship', '--force']).status, 0)
})

test('close passes a drill only on the standard rehearsed line', t => {
  const f = fixture(t)
  const standard = /write `Kill switch: rehearsed by <name> on <YYYY-MM-DD>: PASS` or `Rollback: rehearsed by <name> on <YYYY-MM-DD>: PASS`/
  for (const line of ['- Kill switch: tested 2026-12-10 - PASS', '- Kill switch: verified 2026-12-10', '- Rollback drill: drilled 2026-12-10, NO-GO', '- Kill switch: rehearsed by Mei Chen on 2026-12-10: unsuccessful', '- Kill switch: rehearsed by Mei Chen on 2026-12-10', '- Kill switch: rehearsed by Mei Chen on 2999-01-01: PASS', '- Kill switch drill: broken']) {
    fs.writeFileSync(path.join(f.eng, 'runbook.md'), `# Runbook\n\n${line}\n`)
    const out = f.run(['log', 'phase', 'close'])
    assert.match(out.stderr, /runbook\.md has 1 kill switch or rollback drill line\(s\)/, line)
    assert.match(out.stderr, standard, line)
  }
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch: **rehearsed by Mei Chen on 2026-12-10: PASS**\n- Rollback drill: rehearsed by Mei Chen on 2026-12-11: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n## Rollback drill - 2026-12-10\nResult: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n## Rollback drill - 2026-12-10\nResult: PASSED with notes\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /runbook\.md has 1 kill switch or rollback drill line\(s\)/)
})

test('an unsourced replay of a decision sourced in review is not written again', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'k5.md')
  fs.writeFileSync(notes, 'decision: Use the nightly batch for exports\ndecision: Keep the vendor API read-only\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0)
  fs.writeFileSync(path.join(f.eng, '.debrief-propose'), 'decision: Use the nightly batch for exports [source: call, 2026-12-14]\ndecision: Keep the vendor API read-only [source: call, 2026-12-14]\n')
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  const preview = f.run(['debrief', '--smart', notes, '--replace-proposal'])
  assert.match(preview.stdout, /skipped 2 lines already in the record/)
  const apply = f.run(['debrief', '--apply'])
  assert.equal(apply.status, 0, apply.stderr)
  assert.equal((f.read('decisions.md').match(/Use the nightly batch for exports/g) || []).length, 1)
  assert.equal((f.read('decisions.md').match(/Keep the vendor API read-only/g) || []).length, 1)
})

test('fde --version and -v print the package version and exit 0', t => {
  const f = fixture(t)
  const version = require('../package.json').version
  for (const flag of ['--version', '-v']) {
    const out = f.run([flag])
    assert.equal(out.status, 0, flag)
    assert.equal(out.stdout.trim(), version, flag)
    const npx = spawnSync(process.execPath, [path.resolve(__dirname, '../bin/install.js'), flag], { encoding: 'utf8' })
    assert.equal(npx.status, 0, flag)
    assert.equal(npx.stdout.trim(), version, flag)
  }
})

test('the signer preview shows the stored signer that apply keeps', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'k6.md')
  fs.writeFileSync(notes, 'signer: Maren Okafor [source: call, 2026-12-13]\n')
  assert.equal(f.run(['debrief', '--smart', notes]).status, 0)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  fs.writeFileSync(notes, 'signer: Maren Okafor, Director of Customer Billing [source: call, 2026-12-14]\n')
  const preview = f.run(['debrief', '--smart', notes, '--replace-proposal'])
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(preview.stdout, /→ success\.md {2}signer stays: Maren Okafor \(already on record; success\.md unchanged\)/)
  assert.doesNotMatch(preview.stdout, /→ success\.md {2}\*\*Stakeholder who signs off:\*\* Maren Okafor, Director/)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(f.read('success.md'), /^\*\*Stakeholder who signs off:\*\* Maren Okafor \[source: call, 2026-12-13\]$/m)
})

test('a retire reason with a source tag keeps every tag closed', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'risk', 'Vendor quota stalls the batch [source: call, 2026-12-10]']).status, 0)
  assert.equal(f.run(['log', 'risk', '--retire', 'Vendor quota stalls the batch', '--reason', 'quota raised [source: vendor email, 2026-12-14]', '--owner', 'Dov Thale']).status, 0)
  const line = f.read('risks.md').split('\n').find(l => /\(retired\)/.test(l))
  assert.match(line, /\[reason: quota raised\] \[owner: Dov Thale\] \[source: vendor email, 2026-12-14\]$/)
  const tags = line.match(/\[[^\]]*\]/g)
  assert.ok(tags.every(tag => !tag.slice(1).includes('[')), line)
})

test('a new SHIP verdict does not borrow the result lines of an earlier run', t => {
  const f = fixture(t)
  const write = body => fs.writeFileSync(path.join(f.eng, 'evals.md'), `# Evals\n\n${body}`)
  const nonstandard = /eval receipt is not in the standard format/
  write('## Run 1\n- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n- **Verdict:** SHIP\n\n## Run 2\n- **Verdict:** SHIP\n')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, nonstandard)
  write('## Run 1\n- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n\n## Run 2\n- **Verdict:** SHIP\n')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, nonstandard)
  write('- **Verdict:** SHIP\n- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n- **Verdict:** SHIP\n')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, nonstandard)
  write('## Run 1 2026-12-01\n- Critical fails: 2\n- Golden: 10/20 (threshold: 90%)\n- **Verdict:** NO-SHIP\n\n## Run 2 2026-12-02\n- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n- **Verdict:** SHIP\n')
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
})

test('a negated rehearsed line is not a passed drill', t => {
  const f = fixture(t)
  for (const line of ['- Kill switch: not rehearsed by Mei Chen on 2026-12-10: PASS', '- Kill switch: never rehearsed by Mei Chen on 2026-12-10: PASS', '- Kill switch: no rehearsed by Mei Chen on 2026-12-10: PASS', '- Kill switch: un-rehearsed by Mei Chen on 2026-12-10: PASS', '- Kill switch: yet to be rehearsed by Mei Chen on 2026-12-10: PASS', '- Kill switch: was not rehearsed by Mei Chen on 2026-12-10: PASS']) {
    fs.writeFileSync(path.join(f.eng, 'runbook.md'), `# Runbook\n\n${line}\n`)
    assert.match(f.run(['log', 'phase', 'close']).stderr, /runbook\.md has 1 kill switch or rollback drill line\(s\)/, line)
  }
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch: set the flag off, rehearsed by Mei Chen on 2026-12-10: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
})

test('an unsourced signal on a new date or after another color is not a replay', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'k7.md')
  const debrief = (body, date) => {
    fs.writeFileSync(notes, body)
    assert.equal(f.run(['debrief', '--smart', notes, '--date', date, '--replace-proposal']).status, 0)
    const out = f.run(['debrief', '--apply'])
    assert.equal(out.status, 0, out.stderr)
    return out
  }
  const count = () => (f.read('.signal-ledger').match(/Pia Rook liked the demo/g) || []).length
  debrief('contact: Pia Rook liked the demo [signal:green] [source: call, 2026-12-10]\n', '2026-12-10')
  assert.equal(count(), 1)
  debrief('contact: Pia Rook liked the demo [signal:green]\n', '2026-12-10')
  assert.equal(count(), 1)
  debrief('contact: Pia Rook liked the demo [signal:green]\n', '2026-12-12')
  assert.equal(count(), 2)
  debrief('contact: Pia Rook is worried about the rollout [signal:amber]\n', '2026-12-12')
  debrief('contact: Pia Rook liked the demo [signal:green]\n', '2026-12-12')
  assert.equal(count(), 3)
})

test('ship refuses AI in scope with no verdict line and any verdict word but SHIP', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'success.md'), '\nAI in scope: yes\n')
  const evals = body => fs.writeFileSync(path.join(f.eng, 'evals.md'), `# Evals\n\n${body}`)
  evals('**Last run:** 2026-12-10\n\n| ID | Input | Expected | Result |\n|---|---|---|---|\n| G1 | FAQ | cited answer | pass |\n')
  const none = f.run(['log', 'phase', 'ship'])
  assert.equal(none.status, 1)
  assert.match(none.stderr, /no eval verdict/)
  // success.md already says it, so the hint does not ask for it again.
  assert.doesNotMatch(none.stderr, /When AI is in scope, write 'AI in scope: yes'/)
  for (const word of ['NO SHIP', 'NOSHIP', 'DO NOT SHIP', 'no-ship']) {
    evals(`- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n- **Verdict:** ${word}\n`)
    assert.match(f.run(['log', 'phase', 'ship']).stderr, /latest eval verdict in evals\.md is NO-SHIP/, word)
  }
  for (const word of ['PENDING', 'SHIP-ish', 'TBD']) {
    evals(`- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n- **Verdict:** ${word}\n`)
    const out = f.run(['log', 'phase', 'ship'])
    assert.equal(out.status, 1, word)
    assert.match(out.stderr, /, not SHIP/, word)
  }
  evals('- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n- **Verdict:** SHIP\n')
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
})

test('the latest eval verdict is chosen by run date, then by file order', t => {
  const f = fixture(t)
  const evals = body => fs.writeFileSync(path.join(f.eng, 'evals.md'), `# Evals\n\n${body}`)
  const ship = '- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n- **Verdict:** SHIP\n'
  const noShip = '- Critical fails: 2\n- Golden: 12/20 (threshold: 90%)\n- **Verdict:** NO-SHIP\n'
  evals(`## Run 2026-12-14\n${noShip}\n## Run 2026-12-10\n${ship}`)
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /latest eval verdict in evals\.md is NO-SHIP/)
  evals(`## Run 2026-12-14\n${ship}\n## Run 2026-12-10\n${noShip}`)
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
  assert.equal(f.run(['log', 'phase', 'discover']).status, 0)
  evals(`## Run 2026-12-14\n${ship}\n## Run 2026-12-14\n${noShip}`)
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /NO-SHIP/)
  evals(`## Run A\n${ship}\n## Run B\n${noShip}`)
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /NO-SHIP/)
})

test('ship compares the golden score with the highest bar in the verdict block', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'evals.md'), '# Evals\n\n- Critical fails: 0\n- Golden: 17/20 (threshold: 80%)\n- Threshold agreed with sponsor: 90%\n- **Verdict:** SHIP\n')
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /a score of 17\/20 below the stated threshold \(90%\)/)
  fs.writeFileSync(path.join(f.eng, 'evals.md'), '# Evals\n\n- Critical fails: 0 (must be 0)\n- Golden: 19/20 (threshold: 80%)\n- Threshold agreed with sponsor: 90%\n- Latency target: 300ms\n- **Verdict:** SHIP\n')
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
})

test('a passed rollback report does not cover a kill switch it says was not tested', t => {
  const f = fixture(t)
  const report = '## Rollback drill - 2026-12-10\nResult: PASS\nKill switch not tested in this drill.\n'
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), `# Runbook\n\n${report}`)
  const out = f.run(['log', 'phase', 'close'])
  assert.match(out.stderr, /runbook\.md has 1 kill switch or rollback drill line\(s\) \("Kill switch not tested in this drill\."\)/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), `# Runbook\n\n${report}\n## Kill switch\n- Kill switch: set flag off\n- Kill switch: rehearsed by Mei Chen on 2026-12-11: PASS\n`)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch: set flag off\n- Kill switch drill: pending\n')
  const named = f.run(['log', 'phase', 'close']).stderr
  assert.match(named, /2 kill switch or rollback drill line\(s\) \("Kill switch drill: pending"; "Kill switch: set flag off"\)/)
})

test('a replayed ledger row is not written again', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'k8.md')
  fs.writeFileSync(notes, 'delivery: Triage bot | cost-save | 30% faster | 35% faster | pending | run log | revert flag [source: ci, 2026-12-14]\n')
  for (let i = 0; i < 2; i++) {
    assert.equal(f.run(['debrief', '--smart', notes, '--replace-proposal']).status, 0)
    const apply = f.run(['debrief', '--apply'])
    assert.equal(apply.status, 0, apply.stderr)
  }
  assert.equal((f.read('delivery.md').match(/\| Triage bot \|/g) || []).length, 1)
  fs.writeFileSync(notes, 'delivery: Triage bot | cost-save | 30% faster | 38% faster | pending | run log | revert flag [source: ci, 2026-12-15]\n')
  assert.equal(f.run(['debrief', '--smart', notes, '--replace-proposal']).status, 0)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.equal((f.read('delivery.md').match(/\| Triage bot \|/g) || []).length, 2)
})

test('smart review lists a literal Asked line as a stated ask', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'k9.md')
  fs.writeFileSync(notes, 'Asked: a weekly export of failed claims\n')
  const out = f.run(['debrief', '--smart', notes])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, /stated asks:\n\s+- a weekly export of failed claims/)
})

test('a delivery.md eval receipt passes only with a SHIP verdict and the standard lines', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'success.md'), '\nAI in scope: yes\n')
  const delivery = body => fs.writeFileSync(path.join(f.eng, 'delivery.md'), `# Delivery\n\n${body}`)
  delivery('## Eval\n- Golden 19/20 pass, SHIP\n')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /no eval receipt/)
  delivery('## Ship receipts\n\n| Slice | Audit | Eval |\n|---|---|---|\n| triage | ok | evals.md pass, SHIP |\n')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /no eval receipt/)
  delivery('## Eval receipt\n- Golden: 19/20 pass\n- **Verdict:** SHIP\n')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /eval receipt is not in the standard format/)
  delivery('## Eval receipt\n- Critical fails: 0\n- Golden: 17/20 (threshold: 80%)\n- Threshold agreed with sponsor: 90%\n- **Verdict:** SHIP\n')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /a score of 17\/20 below the stated threshold \(90%\)/)
  delivery('## Eval receipt\n- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n- **Verdict:** NO SHIP\n')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /latest eval verdict in delivery\.md is NO-SHIP/)
  delivery('## Eval receipt\n- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n- **Verdict:** SHIP\n')
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
})

test('a ledger row that returns to an earlier result on a new date is written', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'k10.md')
  const debrief = (measured, date) => {
    fs.writeFileSync(notes, `delivery: Triage bot | cost-save | 30% faster | ${measured} | pending | run log | revert flag [source: ci, ${date}]\n`)
    assert.equal(f.run(['debrief', '--smart', notes, '--date', date, '--replace-proposal']).status, 0)
    const out = f.run(['debrief', '--apply'])
    assert.equal(out.status, 0, out.stderr)
  }
  debrief('35% faster', '2026-12-10')
  debrief('20% faster', '2026-12-12')
  debrief('35% faster', '2026-12-10')
  assert.equal((f.read('delivery.md').match(/\| Triage bot \|/g) || []).length, 2)
  fs.writeFileSync(notes, 'delivery: Triage bot | cost-save | 30% faster | 35% faster | pending | run log | revert flag [source: ci, 2026-12-10]\n')
  assert.equal(f.run(['debrief', '--smart', notes, '--date', '2026-12-14', '--replace-proposal']).status, 0)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  const rows = f.read('delivery.md').split('\n').filter(l => /\| Triage bot \|/.test(l))
  assert.equal(rows.length, 3)
  assert.match(rows[rows.length - 1], /^\| 2026-12-14 \| Triage bot \|.*35% faster/)
})

test('a rehearsed line covers only the drill it names', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Incident playbook: rehearsed by Mei Chen on 2026-12-10: PASS\n- Rollback: redeploy the previous image\n')
  const out = f.run(['log', 'phase', 'close']).stderr
  assert.match(out, /runbook\.md has 1 kill switch or rollback drill line\(s\) \("Rollback: redeploy the previous image"\)/)
  assert.match(out, /a rehearsed line that names no drill \("Incident playbook: rehearsed by Mei Chen on 2026-12-10: PASS"\) - it covers nothing; name the drill on it: "Rollback: rehearsed by \.\.\." or "Kill switch: rehearsed by \.\.\."/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Rollback: rehearsed by Mei Chen on 2026-12-10: PASS\n- Rollback: redeploy the previous image\n- Kill switch: set flag off\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /1 kill switch or rollback drill line\(s\) \("Kill switch: set flag off"\)/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Revert drill: rehearsed by Mei Chen on 2026-12-10: PASS\n- Rollback: redeploy the previous image\n- Flag off: rehearsed by Mei Chen on 2026-12-10: PASS\n- Kill switch: set flag off\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
})

test('a newer kill switch failure blocks close after an older pass', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch: rehearsed by Mei Chen on 2026-12-10: PASS\n- Kill switch: FAIL on 2026-12-12\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /1 kill switch or rollback drill line\(s\) \("Kill switch: FAIL on 2026-12-12"\)/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch: rehearsed by Mei Chen on 2026-12-10: PASS\n- Kill switch: FAIL\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /\("Kill switch: FAIL"\)/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch: FAIL on 2026-12-08\n- Kill switch: rehearsed by Mei Chen on 2026-12-10: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch: rehearsed by Mei Chen on 2026-12-10: PASS\n- Kill switch: FAIL on 2026-12-08\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
})

// When the record is unclear, the check refuses.
const STD_SHIP = '- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n- **Verdict:** SHIP\n'
const evalsWith = (f, body) => fs.writeFileSync(path.join(f.eng, 'evals.md'), `# Evals\n\n${body}`)

test('ship reads a verdict in a table cell, a Verdict column or mid-line', t => {
  const f = fixture(t)
  for (const later of [
    '| Field | Value |\n|---|---|\n| Verdict | NO-SHIP |\n',
    '| Date | Verdict |\n|---|---|\n| 2026-12-05 | NO-SHIP |\n',
    'Final verdict: NO-SHIP\n',
  ]) {
    evalsWith(f, `## Run 2026-12-01\n${STD_SHIP}\n## Run 2026-12-05\n${later}`)
    const out = f.run(['log', 'phase', 'ship'])
    assert.equal(out.status, 1, later)
    assert.match(out.stderr, /latest eval verdict in evals\.md is NO-SHIP/, later)
  }
})

test('ship refuses a SHIP when another verdict is not provably older, and reads four date forms', t => {
  const f = fixture(t)
  evalsWith(f, `Verdict: NO-SHIP\n\n## Run 2026-12-05\n${STD_SHIP}`)
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /the eval verdict "Verdict: NO-SHIP" in evals\.md is not provably older than the SHIP verdict/)
  // Both dated, the NO-SHIP earlier: the SHIP stands, whatever the file order.
  for (const [ship, noShip] of [['12 Dec 2026', 'Dec 5, 2026'], ['2026/12/12', '2026-12-05'], ['Dec 12, 2026', '5 Dec 2026']]) {
    evalsWith(f, `## Run ${ship}\n${STD_SHIP}\n## Run ${noShip}\n- Critical fails: 2\n- Golden: 10/20 (threshold: 90%)\n- **Verdict:** NO-SHIP\n`)
    const ok = f.run(['log', 'phase', 'ship'])
    assert.equal(ok.status, 0, `${ship} / ${noShip}: ${ok.stderr}`)
    assert.equal(f.run(['log', 'phase', 'discover']).status, 0)
  }
})

test('ship refuses a conditional SHIP verdict', t => {
  const f = fixture(t)
  for (const word of ['SHIP with conditions', 'SHIP only after fixing G4', 'SHIP if latency holds']) {
    evalsWith(f, `- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n- **Verdict:** ${word}\n`)
    const out = f.run(['log', 'phase', 'ship'])
    assert.equal(out.status, 1, word)
    assert.match(out.stderr, /not SHIP - a conditional verdict is not a pass/, word)
  }
})

test('ship refuses an eval run dated in the future', t => {
  const f = fixture(t)
  evalsWith(f, `## Run 2999-01-10\n${STD_SHIP}`)
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /eval run dated in the future/)
})

test('close accepts a drill line with the subject in front and shows the accepted form', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch rehearsed by Mei Chen on 2026-12-10: PASS\n- Rollback rehearsed by Mei Chen on 2026-12-11: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch: untested\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /`Kill switch: rehearsed by <name> on <YYYY-MM-DD>: PASS`/)
})

test('fde log eval writes a dated standard receipt and refuses SHIP on failing numbers', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'success.md'), '\nAI in scope: yes\n')
  const bad = f.run(['log', 'eval', '--verdict', 'SHIP', '--golden', '17/20', '--threshold', '90%', '--critical', '0'])
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /numbers say NO-SHIP/)
  assert.equal(f.run(['log', 'eval', '--verdict', 'SHIP', '--golden', '19/20', '--threshold', '90%', '--critical', '1']).status, 1)
  const ok = f.run(['log', 'eval', '--verdict', 'SHIP', '--golden', '19/20', '--threshold', '90%', '--critical', '0', '--date', '2026-12-10'])
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(f.read('evals.md'), /## Eval run 2026-12-10 \(fde log eval, run 1\)\n\n- Critical fails: 0\n- Golden: 19\/20 \(threshold: 90%\)\n- \*\*Verdict:\*\* SHIP\n/)
  const ship = f.run(['log', 'phase', 'ship'])
  assert.equal(ship.status, 0, ship.stderr)
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.equal(f.run(['log', '--undo']).status, 0)
  // evals.md did not exist before the writer: undo removes it.
  assert.equal(fs.existsSync(path.join(f.eng, 'evals.md')), false)
  assert.match(f.run(['--help']).stdout, /fde log eval --verdict SHIP\|NO-SHIP --golden P\/T --threshold X --critical N/)
})

test('fde log drill writes the standard drill line that close reads, and undo removes it', t => {
  const f = fixture(t)
  for (const [kind, subject] of [['kill-switch', 'Kill switch'], ['rollback', 'Rollback']]) {
    const out = f.run(['log', 'drill', kind, '--by', 'Mei Chen', '--result', 'PASS', '--date', '2026-12-10'])
    assert.equal(out.status, 0, out.stderr)
    assert.match(f.read('runbook.md'), new RegExp(`^- ${subject}: rehearsed by Mei Chen on 2026-12-10: PASS$`, 'm'))
  }
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
  assert.equal(f.run(['log', '--undo']).status, 0)
  assert.doesNotMatch(f.read('runbook.md'), /Rollback: rehearsed/)
  assert.equal(f.run(['log', 'drill', 'rollback', '--by', 'Mei Chen', '--result', 'MAYBE']).status, 1)
  assert.match(f.run(['--help']).stdout, /fde log drill rollback\|kill-switch --by "<name>" --result PASS\|FAIL/)
})

test('the ship hint asks for the AI scope line only when success.md lacks it', t => {
  const f = fixture(t)
  evalsWith(f, '**Last run:** 2026-12-10\n')
  assert.equal(f.run(['log', 'decision', 'The triage step calls an LLM to draft replies [source: kickoff, 2026-12-01]']).status, 0)
  fs.appendFileSync(path.join(f.eng, 'success.md'), '\nAI in scope: yes\n')
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /no eval verdict/)
  assert.doesNotMatch(out.stderr, /write 'AI in scope: yes'/)
})

test('the replay preview shows a ledger row already on record as skipped, not pending', t => {
  const f = fixture(t)
  const row = 'Alert | risk-mitigation | alert in 15m | alert in 8m | pending | PR#42 | revert rule'
  assert.equal(f.run(['log', 'delivery', row]).status, 0)
  const notes = path.join(f.cwd, 'k8.md')
  fs.writeFileSync(notes, `delivery: ${row}\n`)
  const out = f.run(['debrief', '--smart', notes])
  assert.equal(out.status, 0, out.stderr)
  const pending = out.stdout.split('skipped on apply')[0]
  assert.doesNotMatch(pending, /reported delivery[^\n]*:\n\s+- Alert/)
  assert.match(out.stdout, /skipped on apply \(already in the record[^\n]*\n\s+- Alert \| risk-mitigation[^\n]*already in the value ledger/)
  assert.match(out.stdout, /skip: Alert \| risk-mitigation[^\n]* is already in the ledger/)
})

test('fde log delivery does not write an identical row twice', t => {
  const f = fixture(t)
  const row = 'Alert | risk-mitigation | alert in 15m | alert in 8m | pending | PR#42 | revert rule'
  assert.equal(f.run(['log', 'delivery', row]).status, 0)
  const again = f.run(['log', 'delivery', row])
  assert.equal(again.status, 0, again.stderr)
  assert.match(again.stdout, /already logged/)
  assert.equal((f.read('delivery.md').match(/\| Alert \| risk-mitigation/g) || []).length, 1)
})

test('doctor gives a hint, not an error, when one name extends another', t => {
  const f = fixture(t)
  const people = (a, b) => fs.writeFileSync(path.join(f.eng, 'stakeholders.md'), `# Stakeholders\n\n| Who | Role | Signal | Last evidence | Notes |\n|---|---|---|---|---|\n| ${a} | Sponsor | green | kickoff | |\n| ${b} | Ops lead | amber | kickoff | |\n\n## Signal history\n\n- [2026-12-02] [signal:amber] ${b} worried about rollout\n- [2026-12-03] [signal:green] ${a} happy with demo\n`)
  people('Ysolde Marchetti', 'Ysolde Marchetti Rao')
  const out = f.run(['doctor'])
  assert.doesNotMatch(out.stdout, /\d+\. .*identity cluster/)
  assert.match(out.stdout, /hint: "ysolde marchetti \/ ysolde marchetti rao"/)
  // A hyphenated surname part names a different person: no hint at all.
  people('Ingrid Solberg', 'Ingrid Solberg-Nakamura')
  const hyphen = f.run(['doctor'])
  assert.doesNotMatch(hyphen.stdout, /identity cluster|hint: "ingrid solberg/)
})

test('a verdict takes its date from the run heading, not from dates in its text', t => {
  const f = fixture(t)
  evalsWith(f, `## Run 2026-12-01\n${STD_SHIP}\n## Run 2026-12-05\n- **Verdict:** NO-SHIP (same failure as the 2025-03-01 incident)\n`)
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /latest eval verdict in evals\.md is NO-SHIP/)
})

test('ship reads verdicts from evals.md and delivery.md together', t => {
  const f = fixture(t)
  evalsWith(f, `## Run 2026-12-01\n${STD_SHIP}`)
  fs.appendFileSync(path.join(f.eng, 'delivery.md'), '\n## Eval receipt 2026-12-05\n\n- **Verdict:** NO-SHIP\n')
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /latest eval verdict in delivery\.md is NO-SHIP/)
})

test('a same-day kill switch or rollback pass and fail blocks close', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch: FAIL on 2026-12-10\n- Kill switch: rehearsed by Mei Chen on 2026-12-10: PASS\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Kill switch: rehearsed by Mei Chen on 2026-12-10: PASS\n')
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), '# Handoff\n\n## Kill switch\n\n- Kill switch drill FAILED on 2026-12-10\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), '# Handoff\n')
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Rollback: rehearsed by Mei Chen on 2026-12-10: PASS\n- Rollback drill FAILED on 2026-12-10\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
})

test('fde log delivery writes a return to an earlier result for the same slice', t => {
  const f = fixture(t)
  const a = 'Alert | risk-mitigation | alert in 15m | alert in 8m | pending | PR#42 | revert rule'
  const b = 'Alert | risk-mitigation | alert in 15m | alert in 12m | pending | PR#43 | revert rule'
  for (const row of [a, b, a]) assert.equal(f.run(['log', 'delivery', row]).status, 0)
  assert.equal((f.read('delivery.md').match(/\| Alert \| risk-mitigation/g) || []).length, 3)
  assert.match(f.run(['log', 'delivery', a]).stdout, /already logged/)
  assert.equal((f.read('delivery.md').match(/\| Alert \| risk-mitigation/g) || []).length, 3)
})

// 5.10.0 e2e: older rows, rollback order, more verdict forms, small refusals.
const LEDGER_HEAD = '# Delivery log\n\n## Value ledger\n\n| Date | Slice | Bucket | Promised | Measured | Accepted by | Evidence | Rollback |\n|---|---|---|---|---|---|---|---|\n'

test('an older-dated ledger row never supersedes a newer accepted row, and debrief says so', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${LEDGER_HEAD}| 2026-12-16 | Supervisor guide | risk-mitigation | zero self-approved drafts | 0 self-approved in 20 replays | Odalys Fenwright 2026-12-16 | [source: readout call, 2026-12-16] | withdraw guide |\n`)
  const notes = path.join(f.cwd, 'old.md')
  fs.writeFileSync(notes, 'delivery: Supervisor guide | risk-mitigation | zero self-approved drafts | pending | pending | pending | withdraw guide\n')
  const preview = f.run(['debrief', '--smart', notes, '--date', '2026-12-11'])
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(preview.stdout, /older than the current ledger row \(2026-12-16\); kept as history/)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(f.read('delivery.md'), /\| 2026-12-11 \| Supervisor guide/)
  const status = f.run(['status'])
  assert.doesNotMatch(status.stdout, /Supervisor guide[^\n]*not yet measured/)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /no accepted row|have no accepted row/)
})

test('a rollback PASS after an earlier FAIL passes the close drill check', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'drill', 'rollback', '--by', 'Mei Chen', '--result', 'FAIL', '--date', '2026-12-10']).status, 0)
  assert.match(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
  assert.equal(f.run(['log', 'drill', 'rollback', '--by', 'Mei Chen', '--result', 'PASS', '--date', '2026-12-15']).status, 0)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
  assert.equal(f.run(['log', 'drill', 'rollback', '--by', 'Mei Chen', '--result', 'FAIL', '--date', '2026-12-16']).status, 0)
  assert.match(f.run(['log', 'phase', 'close']).stderr, /kill switch or rollback drill line/)
})

test('ship refuses a later failing eval in a dash verdict, prose, a delivery log entry or a legend-style line', t => {
  const f = fixture(t)
  const base = `## Run 2026-12-10\n${STD_SHIP}\n`
  evalsWith(f, `${base}## Eval run 2026-12-15\n- Critical fails: 2\n- **Verdict** - NO-SHIP\n`)
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /latest eval verdict in evals\.md is NO-SHIP/)
  evalsWith(f, `${base}## Eval run 2026-12-15\nG4 regressed, so we do not ship this build.\n`)
  assert.equal(f.run(['log', 'phase', 'ship']).status, 1)
  evalsWith(f, base)
  assert.equal(f.run(['log', 'delivery', 'Eval rerun Verdict: NO-SHIP after the G4 regression [source: eval log, 2026-12-15]']).status, 0)
  const logged = f.run(['log', 'phase', 'ship'])
  assert.equal(logged.status, 1)
  assert.match(logged.stderr, /in delivery\.md/)
})

test('ship reads a bold NO-SHIP legend-style line in delivery.md', t => {
  const f = fixture(t)
  evalsWith(f, `## Run 2026-12-10\n${STD_SHIP}`)
  fs.appendFileSync(path.join(f.eng, 'delivery.md'), '\n## Eval receipt 2026-12-15\n\n**Verdict:** NO-SHIP\n')
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /latest eval verdict in delivery\.md is NO-SHIP/)
})

test('critical fails above 0 in an eval block that is not provably older block ship', t => {
  const f = fixture(t)
  evalsWith(f, `## Run 2026-12-10\n${STD_SHIP}\n## Rerun notes 2026-12-15\n- Critical fails: 2\n`)
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /"Critical fails: 2" in evals\.md shows 2 critical fail\(s\)/)
  evalsWith(f, `## Rerun notes 2026-12-01\n- Critical fails: 2\n\n## Run 2026-12-10\n${STD_SHIP}`)
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
})

test('fde log eval refuses a bare whole-number threshold', t => {
  const f = fixture(t)
  const out = f.run(['log', 'eval', '--verdict', 'SHIP', '--golden', '2/30', '--threshold', '1', '--critical', '0'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /--threshold 1 is unclear - write it as a percent \(90%\) or a fraction of the golden set \(18\/20\)/)
})

test('NO-SHIP and access refusals quote the line, and no verdict names fde log eval', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'success.md'), '\nAI in scope: yes\n')
  evalsWith(f, '- Critical fails: 2\n- Golden: 10/20 (threshold: 90%)\n- **Verdict:** NO-SHIP\n')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /is NO-SHIP \("\*\*Verdict:\*\* NO-SHIP"\)/)
  evalsWith(f, '**Last run:** 2026-12-10\n')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /no eval verdict - record the run with fde log eval/)
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), '# Handoff\n\n## Access\n\n| Grant | Who revokes | Status |\n|---|---|---|\n| Prod API key | Mei Chen | open |\n')
  assert.match(f.run(['log', 'phase', 'close', '--force']).stderr + f.run(['doctor']).stdout, /still open or unrevoked \("\| Prod API key \| Mei Chen \| open \|"\)/)
})

test('a same-day rerun from fde log eval wins over the run above it', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'eval', '--verdict', 'NO-SHIP', '--golden', '15/20', '--threshold', '90%', '--critical', '1', '--date', '2026-12-10']).status, 0)
  assert.equal(f.run(['log', 'eval', '--verdict', 'SHIP', '--golden', '19/20', '--threshold', '90%', '--critical', '0', '--date', '2026-12-10']).status, 0)
  assert.match(f.read('evals.md'), /## Eval run 2026-12-10 \(fde log eval, run 2\)/)
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
  assert.equal(f.run(['log', 'phase', 'discover']).status, 0)
  // A hand-written same-day NO-SHIP below the writer block is still unclear.
  fs.appendFileSync(path.join(f.eng, 'evals.md'), '\n## Eval run 2026-12-10\n- **Verdict:** NO-SHIP\n')
  assert.equal(f.run(['log', 'phase', 'ship']).status, 1)
})

// One tokenizer: every verdict form, in every container, reads the same.
test('a newer NO-SHIP after an older SHIP refuses in every form and every container', t => {
  const f = fixture(t)
  const deliveryTemplate = f.read('delivery.md')
  const lineForms = ['Verdict: NO-SHIP', 'Verdict - NO-SHIP', '**Verdict:** NO-SHIP', '**Verdict** - NO-SHIP', '- Verdict: NO-SHIP', '- **Verdict:** NO-SHIP']
  const tableForms = [
    ['| Verdict | NO-SHIP |', '| 2026-12-15 | Verdict | NO-SHIP |'],
    ['| Verdict - NO-SHIP |', '| 2026-12-15 | Verdict - NO-SHIP |'],
    ['| Run | Verdict |\n|---|---|\n| rerun | NO-SHIP |', '| Date | Verdict |\n|---|---|\n| 2026-12-15 | NO-SHIP |'],
  ]
  const older = `## Run 2026-12-10\n${STD_SHIP}`
  const check = (label, prepare) => {
    fs.writeFileSync(path.join(f.eng, 'delivery.md'), deliveryTemplate)
    evalsWith(f, older)
    prepare()
    const out = f.run(['log', 'phase', 'ship'])
    assert.equal(out.status, 1, `${label}: ${out.stdout}${out.stderr}`)
    assert.match(out.stderr, /NO-SHIP|critical fail/, label)
  }
  // A dated critical count blocks like a NO-SHIP, even inside the SHIP's own block.
  const forms = [...lineForms, ...tableForms.map(([plain]) => plain), '- [2026-12-15] [@fde] Eval rerun Verdict: NO-SHIP', '- [2026-12-15] Critical fails: 2']
  for (const form of forms) {
    check(`evals.md: ${form}`, () => evalsWith(f, `${older}\n## Run 2026-12-15\n\n${form}\n`))
    check(`evals.md, inside the SHIP block: ${form}`, () => evalsWith(f, `${older}${/^\|/.test(form) ? '\n' : ''}${form.replace(/^(?![-|[])/, '- [2026-12-15] ')}\n`))
    check(`delivery.md section: ${form}`, () => fs.appendFileSync(path.join(f.eng, 'delivery.md'), `\n## Eval receipt 2026-12-15\n\n${form}\n`))
  }
  for (const form of [...lineForms, 'Critical fails: 2']) {
    check(`delivery log: ${form}`, () => assert.equal(f.run(['log', 'delivery', `Eval rerun ${form.replace(/^- /, '')} [source: eval log, 2026-12-15]`]).status, 0))
  }
  for (const [, dated] of tableForms) {
    check(`delivery log table: ${dated}`, () => fs.appendFileSync(path.join(f.eng, 'delivery.md'), `\n## Shipped\n\n${dated}\n`))
  }
})

test('an entry date wins over the heading date; prose dates never count', t => {
  const f = fixture(t)
  evalsWith(f, `## Run 2026-12-10\n${STD_SHIP}\n## Log 2026-12-15\n- 2026-12-01: Verdict: NO-SHIP\n`)
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
  assert.equal(f.run(['log', 'phase', 'discover']).status, 0)
  evalsWith(f, `## Log 2026-12-01\n- [2026-12-15] Verdict: NO-SHIP\n\n## Run 2026-12-10\n${STD_SHIP}`)
  assert.equal(f.run(['log', 'phase', 'ship']).status, 1)
  evalsWith(f, `## Run 2026-12-10\n${STD_SHIP}\n## Run 2026-12-15\n- Verdict: NO-SHIP (as in the 2025-03-01 incident)\n`)
  assert.equal(f.run(['log', 'phase', 'ship']).status, 1)
})

test('one critical-count parser: a noted label reads in the receipt and blocks in a newer run', t => {
  const f = fixture(t)
  evalsWith(f, '## Run 2026-12-10\n- Critical fails (must be 0): 0\n- Golden: 19/20 (threshold: 90%)\n- **Verdict:** SHIP\n')
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
  assert.equal(f.run(['log', 'phase', 'discover']).status, 0)
  evalsWith(f, `## Run 2026-12-10\n${STD_SHIP}\n## Run 2026-12-15\n- Critical fails (must be 0): 2\n`)
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /shows 2 critical fail\(s\)/)
  evalsWith(f, `## Run 2026-12-10\n${STD_SHIP}\n## Run 2026-12-15\n\n| Case set | Critical fails |\n|---|---|\n| golden | 3 |\n`)
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /shows 3 critical fail\(s\)/)
})

// 5.10.1 e2e
test('undated notes that repeat an earlier ledger row do not hide a newer acceptance', t => {
  const f = fixture(t)
  const pending = '| Supervisor guide | risk-mitigation | zero self-approved drafts | pending | pending | pending | withdraw guide |'
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${LEDGER_HEAD}| 2026-12-10 ${pending}\n| 2026-12-15 | Supervisor guide | risk-mitigation | zero self-approved drafts | 0 self-approved in 20 replays | Odalys Fenwright 2026-12-15 | [source: readout call, 2026-12-15] | withdraw guide |\n`)
  const notes = path.join(f.cwd, 'undated.md')
  fs.writeFileSync(notes, 'delivery: Supervisor guide | risk-mitigation | zero self-approved drafts | pending | pending | pending | withdraw guide\n')
  const preview = f.run(['debrief', '--smart', notes])
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(preview.stdout, /REPLAY WARNING: delivery row "Supervisor guide" repeats an earlier ledger row \(2026-12-10\)/)
  const apply = f.run(['debrief', '--apply'])
  assert.equal(apply.status, 0, apply.stderr)
  assert.equal((f.read('delivery.md').match(/\| Supervisor guide \|/g) || []).length, 2)
  assert.doesNotMatch(f.run(['status']).stdout, /Supervisor guide[^\n]*not yet measured/)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /have no accepted row|no accepted row/)
  // --allow-replay keeps it as history, on the date of the row it repeats.
  assert.equal(f.run(['debrief', '--smart', notes, '--allow-replay']).status, 0)
  const kept = f.run(['debrief', '--apply', '--allow-replay'])
  assert.equal(kept.status, 0, kept.stderr)
  assert.equal((f.read('delivery.md').match(/\| 2026-12-10 \| Supervisor guide \|/g) || []).length, 2)
  assert.doesNotMatch(f.read('delivery.md'), new RegExp(`\\| ${new Date().toISOString().slice(0, 10)} \\| Supervisor guide`))
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /have no accepted row|no accepted row/)
})

test('close needs a passed, dated rollback drill for a rollback section or after ship', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n## Rollback\n\nRedeploy the previous image.\n')
  const out = f.run(['log', 'phase', 'close'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /"Redeploy the previous image\."/)
  assert.match(out.stderr, /fde log drill rollback --by "<name>" --result PASS/)
  assert.equal(f.run(['log', 'drill', 'rollback', '--by', 'Mei Chen', '--result', 'PASS', '--date', '2026-12-10']).status, 0)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /rollback drill/)
  const g = fixture(t)
  assert.equal(g.run(['log', 'phase', 'ship']).status, 0)
  const shipped = g.run(['log', 'phase', 'close'])
  assert.match(shipped.stderr, /a ship phase was logged but no passed rollback drill on record[^\n]*fde log drill rollback/)
})

test('refusals quote the line; no evals.md names fde log eval; a repeat close reruns the checks', t => {
  const f = fixture(t)
  evalsWith(f, '- Critical fails: 0\n- Golden: 19/20 (threshold: 90%)\n- **Verdict:** SHIP with conditions\n')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /is "\*\*Verdict:\*\* SHIP with conditions", not SHIP/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n## Rollback drill - 2026-12-10\nResult: FAIL\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /"Result: FAIL"/)
  fs.rmSync(path.join(f.eng, 'evals.md'))
  fs.appendFileSync(path.join(f.eng, 'success.md'), '\nAI in scope: yes\n')
  assert.match(f.run(['log', 'phase', 'ship']).stderr, /no eval receipt[^\n]*create evals\.md with fde log eval --verdict/)
  assert.equal(f.run(['log', 'phase', 'close', '--force']).status, 0)
  const again = f.run(['log', 'phase', 'close'])
  assert.equal(again.status, 1)
  assert.match(again.stderr, /close check\(s\) still fail/)
})

test('doctor --ready treats an overdue next action as a warning; fde log eval refuses a 0% threshold', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'context.md'), '\n## Next action\n\nSend the export spec to Mei by 2026-12-01\n')
  const ready = f.run(['doctor', '--ready'])
  assert.match(ready.stdout, /warning: next action is overdue/)
  assert.doesNotMatch(ready.stdout, /\d+\. next action is overdue/)
  assert.match(f.run(['doctor']).stdout, /\d+\. next action is overdue/)
  for (const th of ['0%', '0/20', '0.0']) {
    const out = f.run(['log', 'eval', '--verdict', 'SHIP', '--golden', '19/20', '--threshold', th, '--critical', '0'])
    assert.equal(out.status, 1, th)
    assert.match(out.stderr, /is not a bar/, th)
  }
})

test('a replay kept as history never becomes current, even on the acceptance date', t => {
  const f = fixture(t)
  const pending = '| Supervisor guide | risk-mitigation | zero self-approved drafts | pending | pending | pending | withdraw guide |'
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${LEDGER_HEAD}| 2026-12-15 ${pending}\n| 2026-12-15 | Supervisor guide | risk-mitigation | zero self-approved drafts | 0 self-approved in 20 replays | Odalys Fenwright 2026-12-15 | [source: readout call, 2026-12-15] | withdraw guide |\n`)
  const notes = path.join(f.cwd, 'tie.md')
  fs.writeFileSync(notes, 'delivery: Supervisor guide | risk-mitigation | zero self-approved drafts | pending | pending | pending | withdraw guide\n')
  assert.equal(f.run(['debrief', '--smart', notes, '--allow-replay']).status, 0)
  const kept = f.run(['debrief', '--apply', '--allow-replay'])
  assert.equal(kept.status, 0, kept.stderr)
  const rows = f.read('delivery.md').split('\n').filter(l => /\| Supervisor guide \|/.test(l))
  assert.equal(rows.length, 3)
  assert.match(rows[2], /Odalys Fenwright/)
  assert.doesNotMatch(f.run(['status']).stdout, /Supervisor guide[^\n]*not yet measured/)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /no accepted row/)
})

test('close reads a rollback drill recorded in delivery.md', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n## Rollback\n\nRedeploy the previous image.\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /rollback drill/)
  // A drill report section in delivery.md, as rollback.md says.
  fs.appendFileSync(path.join(f.eng, 'delivery.md'), '\n## Rollback drill - 2026-12-10\n\nResult: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /rollback drill/)
  // A later FAIL logged as a delivery entry: the latest event decides.
  assert.equal(f.run(['log', 'delivery', 'Rollback: rehearsed by Mei Chen on 2026-12-12: FAIL']).status, 0)
  assert.match(f.run(['log', 'phase', 'close']).stderr, /rollback drill/)
  assert.equal(f.run(['log', 'delivery', 'Rollback: rehearsed by Mei Chen on 2026-12-14: PASS [source: staging drill, 2026-12-14]']).status, 0)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /rollback drill/)
  // The value ledger's Rollback column is a plan, not a drill.
  const g = fixture(t)
  assert.equal(g.run(['log', 'delivery', 'Alert | risk-mitigation | alert in 15m | alert in 8m | pending | PR#42 | revert rule']).status, 0)
  assert.doesNotMatch(g.run(['log', 'phase', 'close']).stderr, /rollback drill/)
})

// 5.10.2 e2e
const ACCEPTED_GUIDE = '| 2026-12-10 | Supervisor guide | risk-mitigation | every gate clerk trained | 12/12 gate clerks trained (attendance sheet) | Tomas Reyes 2026-12-10 | [source: attendance sheet, Tomas Reyes, 2026-12-10] | pending |\n'
const UNDATED_RE = /undated notes: row kept as history; pass --date to record it as current/

test('undated notes never move the current ledger row, sourced or not, through every path', t => {
  const rows = [
    'delivery: Supervisor guide|risk-mitigation|every gate clerk trained|pending|pending|[source: depot huddle notes, Nia Holt]|pending',
    'delivery: Supervisor guide|risk-mitigation|every gate clerk trained|pending|pending|pending|pending',
    'delivery: Supervisor guide|risk-mitigation|all gate clerks trained|10/12 trained, 2 on leave|pending|[source: depot huddle notes, Nia Holt]|pending',
  ]
  for (const row of rows) {
    for (const mode of ['direct', 'propose', 'ingest']) {
      const f = fixture(t)
      fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${LEDGER_HEAD}${ACCEPTED_GUIDE}`)
      const notes = path.join(f.cwd, 'undated.md')
      fs.writeFileSync(notes, `# Guide follow-up\n- ${row}\n`)
      let out
      if (mode === 'direct') {
        out = f.run(['debrief', notes])
      } else if (mode === 'propose') {
        const preview = f.run(['debrief', '--smart', notes])
        assert.equal(preview.status, 0, preview.stderr)
        assert.match(preview.stdout, UNDATED_RE, `${mode}: ${row}`)
        out = f.run(['debrief', '--apply'])
      } else {
        assert.equal(f.run(['ingest', 'stage', notes, '--source', 'manual', '--title', 'huddle']).status, 0)
        const id = fs.readdirSync(path.join(path.dirname(f.eng), '.inbox')).find(file => file.endsWith('.md'))
        const preview = f.run(['ingest', 'propose', id])
        assert.equal(preview.status, 0, preview.stderr)
        assert.match(preview.stdout, UNDATED_RE, `${mode}: ${row}`)
        out = f.run(['ingest', 'apply'])
      }
      assert.equal(out.status, 0, out.stderr)
      assert.match(out.stdout + out.stderr, UNDATED_RE, `${mode}: ${row}`)
      const ledger = f.read('delivery.md').split('\n').filter(l => /\| Supervisor guide \|/.test(l))
      assert.equal(ledger.length, 2, `${mode}: ${row}`)
      assert.match(ledger[1], /Tomas Reyes 2026-12-10/, `${mode}: ${row}`)
      assert.doesNotMatch(ledger[0], new RegExp(`\\| ${new Date().toISOString().slice(0, 10)} \\|`), `${mode}: ${row}`)
      assert.doesNotMatch(f.run(['status']).stdout, /Supervisor guide[^\n]*not yet measured/, `${mode}: ${row}`)
      assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /no accepted row/, `${mode}: ${row}`)
    }
  }
  // An undated row equal to the current row is already in the record.
  const g = fixture(t)
  fs.writeFileSync(path.join(g.eng, 'delivery.md'), `${LEDGER_HEAD}${ACCEPTED_GUIDE}`)
  const same = path.join(g.cwd, 'same.md')
  fs.writeFileSync(same, 'delivery: Supervisor guide | risk-mitigation | every gate clerk trained | 12/12 gate clerks trained (attendance sheet) | Tomas Reyes 2026-12-10 | [source: attendance sheet, Tomas Reyes, 2026-12-10] | pending\n')
  const again = g.run(['debrief', same])
  assert.match(again.stdout + again.stderr, /already/)
  assert.equal((g.read('delivery.md').match(/\| Supervisor guide \|/g) || []).length, 1)
  // --date records the same notes as current.
  const h = fixture(t)
  fs.writeFileSync(path.join(h.eng, 'delivery.md'), `${LEDGER_HEAD}${ACCEPTED_GUIDE}`)
  const dated = path.join(h.cwd, 'dated.md')
  fs.writeFileSync(dated, `- ${rows[2]}\n`)
  const out = h.run(['debrief', dated, '--date', '2026-12-16'])
  assert.equal(out.status, 0, out.stderr)
  assert.doesNotMatch(out.stdout + out.stderr, UNDATED_RE)
  const ledger = h.read('delivery.md').split('\n').filter(l => /\| Supervisor guide \|/.test(l))
  assert.match(ledger[ledger.length - 1], /\| 2026-12-16 \| Supervisor guide \| risk-mitigation \| all gate clerks trained/)
})

test('the preview names a dated row that replaces an accepted row with a pending one', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${LEDGER_HEAD}${ACCEPTED_GUIDE}`)
  const notes = path.join(f.cwd, 'r5.md')
  fs.writeFileSync(notes, 'date: 2026-12-14\n# Guide follow-up\n- delivery: Supervisor guide|risk-mitigation|every gate clerk trained|pending|pending|[source: depot huddle notes, Nia Holt]|pending\n')
  const preview = f.run(['debrief', '--smart', notes])
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(preview.stdout, /replaces accepted row \(2026-12-10\)/)
  // A measured, accepted row in the notes replaces nothing accepted.
  const g = fixture(t)
  fs.writeFileSync(path.join(g.eng, 'delivery.md'), `${LEDGER_HEAD}${ACCEPTED_GUIDE}`)
  fs.writeFileSync(notes, 'date: 2026-12-14\n- delivery: Supervisor guide|risk-mitigation|every gate clerk trained|12/12 trained|Tomas Reyes 2026-12-14|[source: call, Tomas Reyes, 2026-12-14]|pending\n')
  assert.doesNotMatch(g.run(['debrief', '--smart', notes]).stdout, /replaces accepted row/)
})

test('an older signal in debrief notes is kept as history, never "already in the record"', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'person', 'Pia Rook|Sponsor|green|demo|']).status, 0)
  assert.equal(f.run(['log', 'contact', 'Pia Rook liked the demo [source: demo, 2026-12-15]', '--signal', 'green', '--date', '2026-12-15']).status, 0)
  const notes = path.join(f.cwd, 'old.md')
  fs.writeFileSync(notes, 'date: 2026-12-10\n- contact: Pia Rook worried about the rollout [signal:red] [source: call, 2026-12-10]\n')
  const preview = f.run(['debrief', '--smart', notes])
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(preview.stdout, /older than the current signal; kept as history/)
  assert.doesNotMatch(preview.stdout, /already in the record/)
  const apply = f.run(['debrief', '--apply'])
  assert.equal(apply.status, 0, apply.stderr)
  assert.doesNotMatch(apply.stdout, /already in the record/)
  assert.match(f.read('stakeholders.md'), /\[2026-12-10\][^\n]*\[signal:red\][^\n]*Pia Rook worried about the rollout/)
  assert.match(f.run(['status']).stdout, /\[green \] acme/)
  // Applying the same notes again is a replay.
  fs.writeFileSync(notes, 'date: 2026-12-10\n- contact: Pia Rook worried about the rollout [signal:red] [source: call, 2026-12-10]\n')
  const again = f.run(['debrief', notes])
  assert.match(again.stdout + again.stderr, /already/)
  assert.equal((f.read('stakeholders.md').match(/Pia Rook worried about the rollout/g) || []).length, 1)
})

test('signer: over a placeholder replaces it; preview, apply and doctor agree', t => {
  for (const placeholder of ['unknown - ask', 'TBD', '?']) {
    const f = fixture(t)
    const success = f.read('success.md').replace(/^\*\*Stakeholder who signs off:\*\*.*$/m, `**Stakeholder who signs off:** ${placeholder}`)
    fs.writeFileSync(path.join(f.eng, 'success.md'), success)
    const notes = path.join(f.cwd, 'signer.md')
    fs.writeFileSync(notes, 'signer: Tomas Reyes signs off [source: call, 2026-12-16]\n')
    const preview = f.run(['debrief', '--smart', notes])
    assert.equal(preview.status, 0, preview.stderr)
    assert.match(preview.stdout, /success\.md {2}\*\*Stakeholder who signs off:\*\* Tomas Reyes/, placeholder)
    const apply = f.run(['debrief', '--apply'])
    assert.equal(apply.status, 0, apply.stderr)
    assert.doesNotMatch(apply.stdout, /also named/, placeholder)
    const md = f.read('success.md')
    assert.match(md, /^\*\*Stakeholder who signs off:\*\* Tomas Reyes/m, placeholder)
    assert.doesNotMatch(md, /also named/, placeholder)
    assert.doesNotMatch(f.run(['doctor', '--ready']).stdout, /named customer-side signer/, placeholder)
  }
  // A real name stays the signer; a second name is "also named".
  const g = fixture(t)
  fs.writeFileSync(path.join(g.eng, 'success.md'), g.read('success.md').replace(/^\*\*Stakeholder who signs off:\*\*.*$/m, '**Stakeholder who signs off:** Priya Shah (pending confirmation)'))
  const notes = path.join(g.cwd, 'signer.md')
  fs.writeFileSync(notes, 'signer: Tomas Reyes signs off [source: call, 2026-12-16]\n')
  assert.equal(g.run(['debrief', notes]).status, 0)
  assert.match(g.read('success.md'), /Priya Shah \(pending confirmation\)\n- also named: Tomas Reyes/)
})

test('doctor --ready reads a one-word role in the operating map as a role, not a missing person', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'person', 'Pia Rook|Sponsor|green|demo|']).status, 0)
  const terrain = f.read('terrain.md').replace(/(\| Exception \/ break \|[^\n]*\n\|[-| ]+\|\n)/, '$1| Late appointment change | Clerk | Writes it on a paper list | paper list | truck waits | gate shadowing 2026-11-09 |\n')
  assert.notEqual(terrain, f.read('terrain.md'))
  fs.writeFileSync(path.join(f.eng, 'terrain.md'), terrain)
  const ready = f.run(['doctor', '--ready'])
  assert.doesNotMatch(ready.stdout, /Clerk[^\n]*not in stakeholders|not in stakeholders[^\n]*Clerk/)
  // A decider who is not in stakeholders.md is still a gap.
  fs.appendFileSync(path.join(f.eng, 'decisions.md'), '\n- [2026-12-12] Keep the paper list [approved: Ilse Varga 2026-12-12] [source: call, 2026-12-12]\n')
  assert.match(f.run(['doctor', '--ready']).stdout, /not in stakeholders\.md[^\n]*Ilse Varga/)
})

test('ship warns on a latest kill switch FAIL and says close will require a pass', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'drill', 'kill-switch', '--by', 'Ana Ruiz', '--result', 'PASS', '--date', '2026-12-10']).status, 0)
  assert.equal(f.run(['log', 'drill', 'kill-switch', '--by', 'Ana Ruiz', '--result', 'FAIL', '--date', '2026-12-16']).status, 0)
  const ship = f.run(['log', 'phase', 'ship'])
  assert.equal(ship.status, 0, ship.stderr)
  assert.match(ship.stderr, /warning: the latest kill switch drill failed \("[^"]*FAIL[^"]*"\)[^\n]*close will require a passed kill switch drill[^\n]*fde log drill kill-switch --by "<name>" --result PASS/)
  // A FAIL then a PASS: no warning.
  const g = fixture(t)
  assert.equal(g.run(['log', 'drill', 'kill-switch', '--by', 'Ana Ruiz', '--result', 'FAIL', '--date', '2026-12-10']).status, 0)
  assert.equal(g.run(['log', 'drill', 'kill-switch', '--by', 'Ana Ruiz', '--result', 'PASS', '--date', '2026-12-16']).status, 0)
  const ok = g.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
  assert.doesNotMatch(ok.stderr, /kill switch/)
})

test('a below-bar refusal quotes the receipt line; the drill refusal names the missing drill and the writer', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'evals.md'), '# Evals\n\n## Pass / fail (this ship)\n- **Golden:** 15/20 pass (threshold: 90%)\n- **Critical fails:** 0\n- **Verdict:** SHIP\n<private>\nGolden: 2/20 pass (threshold: 90%) PRIVMARK-EVAL\n</private>\n')
  const low = f.run(['log', 'phase', 'ship'])
  assert.equal(low.status, 1)
  assert.match(low.stderr, /a score of 15\/20 below the stated threshold \(90%\) \("Golden: 15\/20 pass \(threshold: 90%\)"\)/)
  assert.doesNotMatch(low.stderr + low.stdout, /PRIVMARK/)
  const g = fixture(t)
  fs.writeFileSync(path.join(g.eng, 'runbook.md'), '# Runbook\n\n- Rollback: drill pending\n- Kill switch: drill pending\n')
  const close = g.run(['log', 'phase', 'close'])
  assert.match(close.stderr, /no passed rollback drill on record/)
  assert.match(close.stderr, /no passed kill switch drill on record/)
  assert.match(close.stderr, /run fde log drill rollback --by "<name>" --result PASS/)
  assert.match(close.stderr, /fde log drill kill-switch --by "<name>" --result PASS/)
  assert.doesNotMatch(close.stderr, /without a passed drill on record/)
})

// PR #257 review
test('an undated row is placed before a current row that carries an inline comment', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${LEDGER_HEAD}${ACCEPTED_GUIDE.replace('| Supervisor guide |', '| Supervisor guide <!-- renamed 2026-12-09 --> |')}`)
  const notes = path.join(f.cwd, 'undated.md')
  fs.writeFileSync(notes, '- delivery: Supervisor guide|risk-mitigation|every gate clerk trained|pending|pending|pending|pending\n')
  const out = f.run(['debrief', notes])
  assert.equal(out.status, 0, out.stderr)
  const rows = f.read('delivery.md').split('\n').filter(l => /\| Supervisor guide/.test(l))
  assert.equal(rows.length, 2)
  assert.match(rows[1], /Tomas Reyes 2026-12-10/)
  assert.doesNotMatch(f.run(['status']).stdout, /Supervisor guide[^\n]*not yet measured/)
})

test('a dated rerun after an undated update kept as history becomes current', t => {
  const f = fixture(t)
  const today = new Date().toISOString().slice(0, 10)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${LEDGER_HEAD}| ${today} | Supervisor guide | risk-mitigation | every gate clerk trained | 12/12 trained | Tomas Reyes ${today} | [source: attendance sheet, ${today}] | pending |\n`)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, '- delivery: Supervisor guide|risk-mitigation|every gate clerk trained|11/12 trained|pending|[source: huddle notes, Nia Holt]|pending\n')
  assert.match(f.run(['debrief', notes]).stdout, /undated notes: row kept as history/)
  const preview = f.run(['debrief', '--smart', notes, '--date', today])
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(preview.stdout, /replaces accepted row/)
  assert.doesNotMatch(preview.stdout, /REPLAY WARNING|already in the/)
  const apply = f.run(['debrief', '--apply'])
  assert.equal(apply.status, 0, apply.stderr)
  const rows = f.read('delivery.md').split('\n').filter(l => /\| Supervisor guide \|/.test(l))
  assert.equal(rows.length, 3)
  assert.match(rows[2], /11\/12 trained/)
  assert.match(f.run(['status']).stdout, /Supervisor guide[^\n]*claimed, not yet accepted/)
})

test('a ledger with an Acceptance status column gets the status filled, or the preview warns', t => {
  const head = '# Delivery log\n\n## Value ledger\n\n| Date | Slice | Bucket | Promised | Measured | Accepted by | Acceptance status | Evidence | Rollback |\n|---|---|---|---|---|---|---|---|---|\n'
  const accepted = '| 2026-12-10 | Supervisor guide | risk-mitigation | every gate clerk trained | 12/12 trained | Tomas Reyes 2026-12-10 | accepted | [source: attendance sheet, 2026-12-10] | pending |\n'
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${head}${accepted}`)
  const notes = path.join(f.cwd, 'n.md')
  fs.writeFileSync(notes, 'date: 2026-12-14\n- delivery: Supervisor guide|risk-mitigation|every gate clerk trained|12/12 trained, refresher done|Tomas Reyes 2026-12-14|[source: call, Tomas Reyes, 2026-12-14]|pending\n')
  const preview = f.run(['debrief', '--smart', notes])
  assert.doesNotMatch(preview.stdout, /replaces accepted row/)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(f.read('delivery.md'), /\| 2026-12-14 \| Supervisor guide \|[^\n]*\| Tomas Reyes 2026-12-14 \| accepted \|/)
  assert.doesNotMatch(f.run(['status']).stdout, /Supervisor guide[^\n]*(?:claimed|not yet measured)/)
  // A signer with no source: the row is pending, and the preview names the change.
  const g = fixture(t)
  fs.writeFileSync(path.join(g.eng, 'delivery.md'), `${head}${accepted}`)
  fs.writeFileSync(notes, 'date: 2026-12-14\n- delivery: Supervisor guide|risk-mitigation|every gate clerk trained|12/12 trained|Tomas Reyes 2026-12-14|pending|pending\n')
  assert.match(g.run(['debrief', '--smart', notes]).stdout, /replaces accepted row \(2026-12-10\)/)
  assert.equal(g.run(['debrief', '--apply']).status, 0)
  assert.match(g.read('delivery.md'), /\| 2026-12-14 \| Supervisor guide \|[^\n]*\| Tomas Reyes 2026-12-14 \| pending \|/)
})

// 5.10.3 e2e
const UNDATED_SIGNAL_RE = /undated signal kept as history; pass --date to record it as current/

test('an undated signal never moves a dated current signal, from debrief or log person', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'contact', 'Pia Rook worried about the rollout [source: call, 2026-12-14]', '--signal', 'red', '--date', '2026-12-14']).status, 0)
  const notes = path.join(f.cwd, 'undated.md')
  fs.writeFileSync(notes, '# Notebook\n- contact: Pia Rook liked the new plan [signal:green]\n')
  const preview = f.run(['debrief', '--smart', notes])
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(preview.stdout, UNDATED_SIGNAL_RE)
  const apply = f.run(['debrief', '--apply'])
  assert.equal(apply.status, 0, apply.stderr)
  assert.match(apply.stdout, UNDATED_SIGNAL_RE)
  assert.match(f.read('stakeholders.md'), /Pia Rook liked the new plan/)
  assert.doesNotMatch(f.read('stakeholders.md'), new RegExp(`\\[${new Date().toISOString().slice(0, 10)}\\][^\\n]*\\[signal:green\\]`))
  assert.match(f.run(['status']).stdout, /\[RED +\] acme/)
  // With --date the same notes record the signal as current.
  const dated = f.run(['debrief', notes, '--date', '2026-12-16'])
  assert.equal(dated.status, 0, dated.stderr)
  assert.doesNotMatch(dated.stdout, UNDATED_SIGNAL_RE)
  assert.match(f.run(['status']).stdout, /\[green +\] acme/i)
  // log person: a Last evidence cell with no date is undated.
  const g = fixture(t)
  assert.equal(g.run(['log', 'contact', 'Pia Rook worried about the rollout [source: call, 2026-12-14]', '--signal', 'red', '--date', '2026-12-14']).status, 0)
  const person = g.run(['log', 'person', 'Pia Rook|Sponsor|green|liked the plan|'])
  assert.equal(person.status, 0, person.stderr)
  assert.match(person.stdout, UNDATED_SIGNAL_RE)
  assert.match(g.run(['status']).stdout, /\[RED +\] acme/)
  assert.equal(g.run(['log', 'person', 'Pia Rook|Sponsor|green|liked the plan|', '--date', '2026-12-16']).status, 0)
  assert.match(g.run(['status']).stdout, /\[green +\] acme/i)
})

test('close reads drills under the handoff Recovery and Deploy and recover headings', t => {
  for (const heading of ['## Recovery', '## Deploy and recover', '## Drill log']) {
    const f = fixture(t)
    fs.writeFileSync(path.join(f.eng, 'handoff.md'), `# Handoff\n\n${heading}\n\nKill switch: rehearsed by Oskar Vane on 2026-12-11: FAIL\n`)
    const out = f.run(['log', 'phase', 'close'])
    assert.equal(out.status, 1, heading)
    assert.match(out.stderr, /Kill switch: rehearsed by Oskar Vane on 2026-12-11: FAIL/, heading)
    const g = fixture(t)
    assert.equal(g.run(['log', 'phase', 'ship']).status, 0)
    fs.writeFileSync(path.join(g.eng, 'handoff.md'), `# Handoff\n\n${heading}\n\nRollback: rehearsed by Oskar Vane on 2026-12-11: PASS\n`)
    assert.doesNotMatch(g.run(['log', 'phase', 'close']).stderr, /no passed rollback drill on record/, heading)
  }
})

test('doctor --ready reads "N of M" as a pass target', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'success.md'), f.read('success.md').replace(/^\*\*Done when:\*\*.*$/m, '**Done when:** Input: a sync run of 50 work orders\nPass when: 48 of 50 work orders sync to WOS'))
  assert.doesNotMatch(f.run(['doctor', '--ready']).stdout, /binary acceptance check/)
})

test('the critical-fails refusal quotes its line', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'evals.md'), '# Evals\n\n## Pass / fail (this ship)\n- **Golden:** 20/20 pass (threshold: 90%)\n- **Critical fails:** 2\n- **Verdict:** SHIP\n')
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /2 critical fail\(s\) \("Critical fails: 2"\)/)
})

test('log delivery names a pending row that replaces an accepted row', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${LEDGER_HEAD}${ACCEPTED_GUIDE}`)
  const out = f.run(['log', 'delivery', 'Supervisor guide | risk-mitigation | every gate clerk trained | pending | pending | pending | pending'])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, /replaces accepted row \(2026-12-10\)/)
})

test('receipts does not count a record file name as a source', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'decisions.md'), '\n## Plan\n\n| Step | Owner | Where |\n|---|---|---|\n| Run the golden set before ship | FDE | evals.md |\n')
  const out = f.run(['receipts', 'golden set'])
  assert.equal(out.status, 0, out.stderr)
  assert.doesNotMatch(out.stdout, /ON RECORD/)
  assert.match(out.stdout, /Run the golden set[^\n]*\[source missing\]/)
})

test('a late next action dated before the current one is kept as history', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'n.md')
  fs.writeFileSync(notes, 'date: 2026-12-02\n- next: Send the export spec by 2026-12-20\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  fs.writeFileSync(notes, 'date: 2026-11-17\n- next: Book the depot visit\n')
  const late = f.run(['debrief', notes])
  assert.equal(late.status, 0, late.stderr)
  assert.match(late.stdout, /older than the current next action \(2026-12-02\); kept as history/)
  const next = () => (f.read('context.md').split(/^## Next action/m)[1] || '').split(/^## /m)[0]
  assert.match(next(), /Send the export spec/)
  assert.doesNotMatch(next(), /Book the depot visit/)
  assert.match(f.read('context.md'), /Book the depot visit/)
  fs.writeFileSync(notes, '- next: Call the depot\n')
  const undated = f.run(['debrief', notes])
  assert.equal(undated.status, 0, undated.stderr)
  assert.match(undated.stdout, /undated next action kept as history; pass --date to record it as current/)
  assert.match(next(), /Send the export spec/)
  fs.writeFileSync(notes, 'date: 2026-12-10\n- next: Call the depot\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.match(next(), /Call the depot/)
})

test('status --all lists the current value row first, not a superseded one', t => {
  const f = fixture(t)
  assert.equal(f.run(['resume', '--init', 'beta']).status, 0)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${LEDGER_HEAD}| 2026-12-01 | Supervisor guide | risk-mitigation | every gate clerk trained | 6/12 trained | pending | [source: sheet, 2026-12-01] | pending |\n${ACCEPTED_GUIDE}| 2026-12-11 | Gate list | cost-save | paper list gone | 0 paper lists | Tomas Reyes 2026-12-11 | [source: audit, 2026-12-11] | pending |\n`)
  const out = f.run(['status', '--all'])
  assert.equal(out.status, 0, out.stderr)
  const block = out.stdout.split('\n')
  const at = block.findIndex(l => /\] acme\b/.test(l))
  assert.notEqual(at, -1, out.stdout)
  // The value lines print above the engagement line.
  const value = block.slice(0, at).reverse().find(l => /Supervisor guide|Gate list/.test(l)) || ''
  assert.match(value, /accepted by/)
  assert.doesNotMatch(value, /superseded/)
})

// PR #259 review
test('a replay of the current next action keeps its saved date', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'n.md')
  fs.writeFileSync(notes, 'date: 2026-12-02\n- next: Send the export spec by 2026-12-20\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  const mark = /Send the export spec by 2026-12-20 <!-- fde:next-date 2026-12-02 -->/
  assert.match(f.read('context.md'), mark)
  for (const body of ['- next: Send the export spec by 2026-12-20\n', 'date: 2026-11-17\n- next: Send the export spec by 2026-12-20\n']) {
    fs.writeFileSync(notes, body)
    const out = f.run(['debrief', notes])
    assert.equal(out.status, 0, out.stderr)
    assert.match(f.read('context.md'), mark, body)
  }
})

test('a same-day replay of earlier notes does not restore a superseded next action', t => {
  const f = fixture(t)
  const first = path.join(f.cwd, 'a.md'), second = path.join(f.cwd, 'b.md')
  fs.writeFileSync(first, 'date: 2026-12-02\n- next: Book the depot visit\n')
  fs.writeFileSync(second, 'date: 2026-12-02\n- next: Send the export spec\n')
  assert.equal(f.run(['debrief', first]).status, 0)
  assert.equal(f.run(['debrief', second]).status, 0)
  assert.equal(f.run(['debrief', first]).status, 0)
  const next = (f.read('context.md').split(/^## Next action/m)[1] || '').split(/^## /m)[0]
  assert.match(next, /Send the export spec/)
  assert.doesNotMatch(next, /Book the depot visit/)
})

test('a dated rerun of a sourced signal kept as history becomes current', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'contact', 'Pia Rook worried about the rollout [source: call, 2026-12-14]', '--signal', 'red', '--date', '2026-12-14']).status, 0)
  const notes = path.join(f.cwd, 'n.md')
  fs.writeFileSync(notes, '- contact: Pia Rook liked the new plan [signal:green] [source: call, Nia Holt]\n')
  const undated = f.run(['debrief', notes])
  assert.equal(undated.status, 0, undated.stderr)
  assert.match(undated.stdout, /undated signal kept as history/)
  assert.match(f.run(['status']).stdout, /\[RED +\] acme/)
  const dated = f.run(['debrief', notes, '--date', '2026-12-16'])
  assert.equal(dated.status, 0, dated.stderr)
  assert.match(f.run(['status']).stdout, /\[green +\] acme/i)
})

test('a meeting date from a private block never appears in debrief output', t => {
  const canary = '2026-11-03'
  const notes = '---\n<private>\ndate: 2026-11-03\n</private>\n---\n- next: Book the depot visit\n- decision: Keep the paper list [source: call, Nia Holt]\n- delivery: Gate list|cost-save|paper list gone|pending|pending|pending|pending\n'
  for (const mode of ['smart', 'direct', 'dry']) {
    const f = fixture(t)
    const file = path.join(f.cwd, 'p.md')
    fs.writeFileSync(file, notes)
    const runs = mode === 'smart'
      ? [f.run(['debrief', '--smart', file]), f.run(['debrief', '--review']), f.run(['debrief', '--apply'])]
      : [f.run(mode === 'dry' ? ['debrief', '--dry-run', file] : ['debrief', file])]
    for (const r of runs) {
      assert.equal(r.status, 0, r.stderr)
      assert.ok(!(r.stdout + r.stderr).includes(canary), `${mode}: ${r.stdout}${r.stderr}`)
    }
    const propose = path.join(f.eng, '.debrief-propose')
    if (fs.existsSync(propose)) assert.ok(!fs.readFileSync(propose, 'utf8').includes(canary), mode)
  }
})

// ---------- 5.10.4 field run ----------

const UNDATED_KIND_RE = kind => new RegExp(`undated notes: ${kind} kept undated; pass --date to date it`)
const TODAY = () => new Date().toISOString().slice(0, 10)

test('undated notes never stamp a decision with today over a dated decision', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'decision: manifest closes 15 minutes before sailing [source: ops call, Pell Ashdown]\n')
  assert.equal(f.run(['debrief', notes, '--date', '2026-12-05']).status, 0)
  fs.writeFileSync(notes, 'decision: manifest closes 10 minutes before sailing [source: gate chat, Pell Ashdown]\n')
  const dry = f.run(['debrief', '--dry-run', notes])
  assert.equal(dry.status, 0, dry.stderr)
  assert.match(dry.stdout, UNDATED_KIND_RE('decision'))
  assert.doesNotMatch(dry.stdout, new RegExp(`\\[${TODAY()}\\][^\\n]*10 minutes`))
  const out = f.run(['debrief', notes])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, UNDATED_KIND_RE('decision'))
  const md = f.read('decisions.md')
  assert.match(md, /- \[undated\][^\n]*manifest closes 10 minutes/)
  assert.doesNotMatch(md, new RegExp(`\\[${TODAY()}\\][^\\n]*10 minutes`))
  // receipts and prep never rank the undated entry as the most recent.
  const receipts = f.run(['receipts', 'manifest closes'])
  assert.equal(receipts.status, 0, receipts.stderr)
  const hits = receipts.stdout.split('\n').filter(l => /decisions\.md:\d+/.test(l))
  assert.match(hits[0], /15 minutes/, receipts.stdout)
  const prep = f.run(['prep'])
  const recent = prep.stdout.split('Recent decisions')[1].split('Walk in with')[0]
  const lines = recent.split('\n').filter(l => l.trim())
  assert.match(lines[0], /15 minutes/, prep.stdout)
  assert.match(recent, /undated[^\n]*10 minutes|10 minutes[^\n]*undated/i, prep.stdout)
  // The remedy works: the same line with --date is recorded, dated.
  const dated = f.run(['debrief', notes, '--date', '2026-12-12'])
  assert.equal(dated.status, 0, dated.stderr + dated.stdout)
  assert.match(f.read('decisions.md'), /- \[2026-12-12\][^\n]*manifest closes 10 minutes/)
})

test('undated notes keep risks and contacts undated over dated entries', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'risk: parser drops the new sailing IDs\ncontact: Lowri Tate owns the booking pipeline\n')
  assert.equal(f.run(['debrief', notes, '--date', '2026-12-05']).status, 0)
  fs.writeFileSync(notes, 'risk: scanner offline at the gate\ncontact: Lowri Tate moved to the night shift\n')
  const out = f.run(['debrief', notes])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, UNDATED_KIND_RE('risk'))
  assert.match(out.stdout, UNDATED_KIND_RE('contact'))
  assert.match(f.read('risks.md'), /- \[undated\][^\n]*scanner offline/)
  assert.match(f.read('stakeholders.md'), /- \[undated\][^\n]*night shift/)
  assert.doesNotMatch(f.read('risks.md') + f.read('stakeholders.md'), new RegExp(`\\[${TODAY()}\\]`))
  // An undated risk is still an open risk.
  assert.match(f.run(['prep']).stdout, /scanner offline at the gate/)
})

test('notes headings dated 17 Nov 2026 or Nov 17, 2026 date the entries', t => {
  for (const heading of ['# Steering call 17 Nov 2026', '# Steering call Nov 17, 2026', '# Steering call\ndate: 17 Nov 2026']) {
    const f = fixture(t)
    const notes = path.join(f.cwd, 'notes.md')
    fs.writeFileSync(notes, 'decision: weekly walk-up counts [source: kickoff]\n')
    assert.equal(f.run(['debrief', notes, '--date', '2026-11-10']).status, 0)
    fs.writeFileSync(notes, `${heading}\n\ndecision: daily walk-up counts [source: steering call]\n`)
    const out = f.run(['debrief', notes])
    assert.equal(out.status, 0, out.stderr)
    assert.doesNotMatch(out.stdout, UNDATED_KIND_RE('decision'), heading)
    assert.match(f.read('decisions.md'), /- \[2026-11-17\][^\n]*daily walk-up counts/, heading)
  }
})

test('a date inside a private block does not date the entries', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'decision: keep the clipboard check [source: kickoff]\n')
  assert.equal(f.run(['debrief', notes, '--date', '2026-11-10']).status, 0)
  fs.writeFileSync(notes, '---\n<private>\ndate: 2026-11-03\n</private>\n---\ndecision: drop the clipboard check [source: depot call]\n')
  const out = f.run(['debrief', notes])
  assert.equal(out.status, 0, out.stderr)
  assert.doesNotMatch(out.stdout + out.stderr, /2026-11-03/)
  assert.match(f.read('decisions.md'), /- \[undated\][^\n]*drop the clipboard check/)
  assert.doesNotMatch(f.read('decisions.md'), /2026-11-03/)
  const doc = fs.readFileSync(path.resolve(__dirname, '../skills/fde/references/debrief.md'), 'utf8')
  assert.match(doc, /date inside a `<private>` block does not date the entries/)
})

const QF_RUNBOOK = '# Runbook\n\n## Deploy and recover\nDeploy through the booking team\'s normal pipeline. Roll back: disable the job; banners clear; clipboard check resumes (drill below).\n\n## Drill log\n\n- Rollback: rehearsed by Lowri Tate on 2026-12-01: FAIL\n- Rollback: rehearsed by Lowri Tate on 2026-12-03: PASS\n\n## Rollback drill - 2026-12-01\nChange: QF-1 v1.1\nResult: FAIL\n\n## Rollback drill - 2026-12-03\nChange: QF-1 v1.2\nResult: PASS\n'

test('a drill reference under Deploy and recover never hides a later FAIL', t => {
  for (const ref of ['(drill below)', '(see drill log)']) {
    const f = fixture(t)
    fs.writeFileSync(path.join(f.eng, 'runbook.md'), QF_RUNBOOK.replace('(drill below)', ref))
    assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /rollback drill/, ref)
    assert.equal(f.run(['log', 'drill', 'rollback', '--by', 'Lowri Tate', '--result', 'FAIL', '--date', '2026-12-15']).status, 0)
    const out = f.run(['log', 'phase', 'close'])
    assert.equal(out.status, 1, ref)
    assert.match(out.stderr, /no passed rollback drill on record/, ref)
  }
  // The same for a kill switch named on the reference line.
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n## Deploy and recover\nDeploy: copy the tagged release to the VM and restart the job. Roll back: redeploy the previous tag (drill below). Kill switch: set HOLDASSIST_OFF=1 in the job environment.\n\n## Drill log\n\n- Rollback: rehearsed by Ines Halloran on 2026-12-04: PASS\n- Kill switch: rehearsed by Tomas Varga on 2026-12-04: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /drill/)
  assert.equal(f.run(['log', 'drill', 'kill-switch', '--by', 'Tomas Varga', '--result', 'FAIL', '--date', '2026-12-15']).status, 0)
  assert.match(f.run(['log', 'phase', 'close']).stderr, /no passed kill switch drill on record/)
})

test('a newer dated drill FAIL blocks wherever it sits, and 15 Dec 2026 is a date', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Rollback: rehearsed by Lowri Tate on 15 Dec 2026: FAIL\n- Rollback: rehearsed by Lowri Tate on 2026-12-10: PASS\n- Kill switch: rehearsed by Lowri Tate on 2026-12-10: PASS\n')
  const out = f.run(['log', 'phase', 'close'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /no passed rollback drill on record/)
  // The FAIL dated first and the PASS after it: the PASS stands.
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n- Rollback: rehearsed by Lowri Tate on 2026-12-10: PASS\n- Rollback: rehearsed by Lowri Tate on 1 Dec 2026: FAIL\n- Kill switch: rehearsed by Lowri Tate on Dec 10, 2026: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /drill/)
})

test('PASS with a trailing note passes; a failing note does not', t => {
  const f = fixture(t)
  const ks = '- Kill switch: rehearsed by Oskar Vane on 2026-12-09: PASS\n'
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), `# Runbook\n\n- Rollback: rehearsed by Oskar Vane on 2026-12-09: PASS (with manual cache clear)\n${ks}`)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /drill/)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), `# Runbook\n\n- Rollback: rehearsed by Oskar Vane on 2026-12-09: PASS (partial failure on the cache)\n${ks}`)
  assert.match(f.run(['log', 'phase', 'close']).stderr, /no passed rollback drill on record/)
})

test('AI in scope: no in success.md turns the AI heuristic off', t => {
  for (const line of ['**AI in scope:** no', 'AI in scope: no']) {
    const f = fixture(t)
    fs.writeFileSync(path.join(f.eng, 'brief.md'), '# Brief\n\nAn AI model classifies carrier invoices before payment.\n')
    fs.appendFileSync(path.join(f.eng, 'success.md'), `\n${line}\n`)
    const out = f.run(['log', 'phase', 'ship'])
    assert.equal(out.status, 0, out.stderr)
    assert.match(out.stdout + out.stderr, /AI scope declared no in success\.md/, line)
    assert.doesNotMatch(f.run(['doctor']).stdout, /AI in scope but no eval receipt/, line)
  }
})

test('a heuristic AI gate names the line that turned it on; yes and no together keep it on', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'brief.md'), '# Brief\n\nAn AI model classifies carrier invoices before payment.\n')
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /brief\.md: "An AI model classifies carrier invoices/)
  assert.match(out.stderr, /AI in scope: no/)
  fs.appendFileSync(path.join(f.eng, 'success.md'), '\n**AI in scope:** no\n**AI in scope:** yes\n')
  assert.equal(f.run(['log', 'phase', 'ship']).status, 1)
})

test('a NO-SHIP token in a receipt section, a receipts cell or a log entry is a NO-SHIP verdict', t => {
  const f = fixture(t)
  evalsWith(f, `## Run 2026-12-01\n${STD_SHIP}`)
  for (const delivery of [
    '# Delivery log\n\n- [2026-12-05] Eval receipt: NO-SHIP on the mould notes\n',
    '# Delivery log\n\n## Ship receipts\n\n| Slice | Eval |\n|---|---|\n| Gate list | evals.md 2026-12-10 NO-SHIP |\n',
    '# Delivery log\n\n## Eval receipt\n\nEval receipt: NO-SHIP - golden 14/20\n',
  ]) {
    fs.writeFileSync(path.join(f.eng, 'delivery.md'), delivery)
    const out = f.run(['log', 'phase', 'ship'])
    assert.equal(out.status, 1, delivery)
    assert.match(out.stderr, /NO-SHIP/, delivery)
  }
  // An older NO-SHIP log entry does not block a later SHIP, and status prose does not count.
  evalsWith(f, `## Run 2026-12-05\n${STD_SHIP}`)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), '# Delivery log\n\n- [2026-11-28] Eval receipt: NO-SHIP on the mould notes\n\n## Status - 2026-12-16\n\n**C:** one NO-SHIP eval on 2026-11-28 was fixed before release.\n')
  const ok = f.run(['log', 'phase', 'ship'])
  assert.equal(ok.status, 0, ok.stderr)
})

test('log delivery and accept refuse an unknown bucket; accept refuses a date before the measurement', t => {
  const f = fixture(t)
  const bad = f.run(['log', 'delivery', 'Driver app|happiness|drivers happier|pending|pending|[source: depot huddle 2026-12-13]|pending'])
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /unknown value bucket "happiness"[^\n]*cost-save, risk-mitigation, revenue-uplift/)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${LEDGER_HEAD}| 2026-12-10 | Driver app | happiness | drivers happier | 4.1 of 5 | pending | [source: survey] | pending |\n| 2026-12-10 | Work order sync | cost-save | 30 min saved | 28 min saved | pending | [source: timing sheet] | pending |\n`)
  const acc = f.run(['log', 'accept', 'Driver app', 'Hana Ruiz, 2026-12-12', '[source: email 2026-12-12]'])
  assert.equal(acc.status, 1)
  assert.match(acc.stderr, /unknown value bucket "happiness"/)
  const early = f.run(['log', 'accept', 'Work order sync', 'Hana Ruiz, 2025-01-01', '[source: email 2025-01-01]'])
  assert.equal(early.status, 1)
  assert.match(early.stderr, /acceptance date 2025-01-01 is before the measurement \(2026-12-10\)/)
  assert.equal(f.run(['log', 'accept', 'Work order sync', 'Hana Ruiz, 2026-12-12', '[source: email 2026-12-12]']).status, 0)
})

test('debrief --smart finds a signer at the depot and a titled final say', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'Hana Ruiz signs off on the pilot result at the depot.\n')
  assert.match(f.run(['debrief', '--smart', notes]).stdout, /signs off:\*\* Hana Ruiz/)
  const g = fixture(t)
  fs.writeFileSync(notes, 'Joel Marsh (Fleet Director) has final say.\n')
  assert.match(g.run(['debrief', '--smart', notes]).stdout, /signs off:\*\* Joel Marsh/)
})

// ---------- 5.10.5 field run ----------

const TODAY5105 = () => new Date().toISOString().slice(0, 10)
// The record lines a route added: every line of the record files that was not
// there before. The "(applied <time>)" stamp of a context.md debrief heading
// is when the notes were applied, not an entry date.
const RECORD_FILES_5105 = ['decisions.md', 'risks.md', 'stakeholders.md', '.signal-ledger', 'delivery.md', 'context.md', 'success.md']
const recordSnapshot = f => Object.fromEntries(RECORD_FILES_5105.map(file => {
  const p = path.join(f.eng, file)
  return [file, fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '']
}))
const addedLines = (before, after) => RECORD_FILES_5105.flatMap(file => {
  const old = new Set(before[file].split('\n'))
  // The ingest provenance line records when the notes were staged; it is not an entry.
  return after[file].split('\n').filter(l => !old.has(l) && !/^- via:\S+ .*\(staged /.test(l)).map(l => `${file}: ${l.replace(/\(applied \d{4}-\d{2}-\d{2} \d{2}:\d{2}\)/, '')}`)
})

const UNDATED_NOTES_5105 = [
  'hallway scribbles, no date',
  'decision: kiln alarm at 8C',
  'risk: recipe curves live in a binder',
  'contact: Sefa Okafor wants the night shift view',
  'contact: Bram Holt worried about alert noise [signal:amber]',
  'next: digitise the cobalt recipe curves',
  'delivery: Batch reconciliation|risk-mitigation|95% auto-reconciled|97% live|pending|[source: report]|stop the service',
  'signer: Sefa Okafor',
].join('\n') + '\n'

test('debrief and ingest never write today on any entry from undated notes', t => {
  for (const seeded of [false, true]) {
    for (const route of ['direct', 'dry', 'smart', 'ingest']) {
      const f = fixture(t)
      const notes = path.join(f.cwd, 'notes.md')
      if (seeded) {
        fs.writeFileSync(notes, 'decision: kiln alarm at 5C\nrisk: firmware drift\ncontact: Marit Vey keen [signal:green]\n')
        assert.equal(f.run(['debrief', notes, '--date', '2026-11-02']).status, 0)
      }
      fs.writeFileSync(notes, UNDATED_NOTES_5105)
      const before = recordSnapshot(f)
      const outs = []
      if (route === 'direct') outs.push(f.run(['debrief', notes]))
      if (route === 'dry') outs.push(f.run(['debrief', '--dry-run', notes]))
      if (route === 'smart') outs.push(f.run(['debrief', '--smart', notes]), f.run(['debrief', '--apply']))
      if (route === 'ingest') {
        outs.push(f.run(['ingest', 'stage', notes, '--source', 'manual', '--title', 'hallway']))
        const id = fs.readdirSync(path.join(path.dirname(f.eng), '.inbox')).find(file => file.endsWith('.md'))
        outs.push(f.run(['ingest', 'propose', id]), f.run(['ingest', 'apply']))
      }
      for (const o of outs) assert.equal(o.status, 0, `${route}: ${o.stderr}`)
      const where = `${route}${seeded ? ' (seeded)' : ''}`
      const added = addedLines(before, recordSnapshot(f))
      if (route !== 'dry') assert.ok(added.some(l => /\[undated\]/.test(l)), `${where}: ${added.join('\n')}`)
      assert.ok(!added.some(l => l.includes(TODAY5105())), `${where}:\n${added.join('\n')}`)
      const previews = outs.flatMap(o => o.stdout.split('\n')).filter(l => /^→ /.test(l) && !/^→ context\.md {2}- via:\S+ .*\(staged /.test(l))
      assert.ok(!previews.some(l => l.includes(TODAY5105())), `${where}:\n${previews.join('\n')}`)
    }
  }
})

test('the first line of the notes dates the entries, even with no dated entry on record', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'Tessaly kickoff 2026-11-02\ndecision: kiln alarm at 5C [source: kickoff]\ncontact: Marit Vey keen on alerts [signal:green]\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.match(f.read('decisions.md'), /- \[2026-11-02\][^\n]*kiln alarm at 5C/)
  assert.match(f.read('stakeholders.md'), /- \[2026-11-02\][^\n]*\[signal:green\] Marit Vey/)
  fs.writeFileSync(notes, '## Review call\ndecision: kiln alarm at 8C [source: review]\n')
  assert.equal(f.run(['debrief', notes, '--date', '2026-11-20']).status, 0)
  const prep = f.run(['prep']).stdout.split('Recent decisions')[1]
  assert.match(prep.split('\n').find(l => l.trim()), /8C/, prep)
})

test('a numeric date is ambiguous and a private-only date stays undated, in an empty record', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'call 02/11/2026\ndecision: weekly review of the kiln log\n')
  const out = f.run(['debrief', notes])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, /ambiguous date 02\/11\/2026; pass --date YYYY-MM-DD/)
  assert.match(f.read('decisions.md'), /- \[undated\][^\n]*weekly review/)
  const g = fixture(t)
  fs.writeFileSync(notes, '---\n<private>\ndate: 2026-11-03\n</private>\n---\nrisk: binder curves\n')
  const priv = g.run(['debrief', notes])
  assert.equal(priv.status, 0, priv.stderr)
  assert.doesNotMatch(priv.stdout + priv.stderr, /2026-11-03/)
  assert.match(g.read('risks.md'), /- \[undated\][^\n]*binder curves/)
})

test('the smart preview shows each undated entry once', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'decision: kiln alarm at 5C\nrisk: firmware drift\n')
  assert.equal(f.run(['debrief', notes, '--date', '2026-11-02']).status, 0)
  fs.writeFileSync(notes, 'decision: duplicate kiln rows are dropped [source: hallway chat]\nrisk: recipe curves in a binder [source: hallway chat]\n')
  const out = f.run(['debrief', '--smart', notes])
  assert.equal(out.status, 0, out.stderr)
  const after = out.stdout.split('Keep the prefixes; the preview gate stays.')[1]
  assert.equal(after.split('duplicate kiln rows are dropped').length - 1, 1, after)
  assert.equal(after.split('recipe curves in a binder').length - 1, 1, after)
})

test('log delivery takes --date, and accept checks only an explicit measurement date', t => {
  const f = fixture(t)
  // Logged late with no date: accept goes ahead and says the date was not checked.
  assert.equal(f.run(['log', 'delivery', 'Batch reconciliation|risk-mitigation|95% auto-reconciled|97% live (Marit Vey report)|pending|[source: report]|stop service']).status, 0)
  const late = f.run(['log', 'accept', 'Batch reconciliation', 'Sefa Okafor, 2026-12-14', '[source: plant meeting 2026-12-14]'])
  assert.equal(late.status, 0, late.stderr)
  assert.match(late.stdout, /measurement date unknown; acceptance date not checked/)
  // --date is a measurement date.
  assert.equal(f.run(['log', 'delivery', 'Kiln alerts|cost-save|alerts in 5 min|4 min|pending|[source: kiln log]|flag off', '--date', '2026-12-10']).status, 0)
  const early = f.run(['log', 'accept', 'Kiln alerts', 'Sefa Okafor, 2026-12-09', '[source: email 2026-12-09]'])
  assert.equal(early.status, 1)
  assert.match(early.stderr, /acceptance date 2026-12-09 is before the measurement \(2026-12-10\)/)
  // A window ends on its last day.
  assert.equal(f.run(['log', 'delivery', 'Glaze QC|cost-save|97%|97% (233 of 240) live over 2026-12-07..11|pending|[source: live report 2026-12-11]|stop']).status, 0)
  const inWindow = f.run(['log', 'accept', 'Glaze QC', 'Sefa Okafor, 2026-12-09', '[source: plant meeting 2026-12-09]'])
  assert.equal(inWindow.status, 1)
  assert.match(inWindow.stderr, /before the measurement \(2026-12-11\)/)
  assert.equal(f.run(['log', 'accept', 'Glaze QC', 'Sefa Okafor, 2026-12-11', '[source: weekly review 2026-12-11]']).status, 0)
})

test('one row validator: log delivery, debrief and close refuse a bad bucket or an acceptance before its measurement', t => {
  const f = fixture(t)
  const early = f.run(['log', 'delivery', 'Glue|cost-save|x|3h over 2026-12-08..12|Wren Talbot, 2025-01-01|[source: s]|r'])
  assert.equal(early.status, 1)
  assert.match(early.stderr, /acceptance date 2025-01-01 is before the measurement \(2026-12-12\)/)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'delivery: Spine|happiness|x|y|pending|[source: s]|r\ndelivery: Glue|cost-save|x|3h over 2026-12-08..12|Wren Talbot, 2025-01-01|[source: s]|r\n')
  const dry = f.run(['debrief', '--dry-run', notes, '--date', '2026-12-12'])
  assert.match(dry.stdout, /skipped delivery row "Spine" - unknown value bucket "happiness"/)
  assert.match(dry.stdout, /skipped delivery row "Glue" - the acceptance date 2025-01-01 is before the measurement/)
  assert.equal(f.run(['debrief', notes, '--date', '2026-12-12']).status, 0)
  assert.doesNotMatch(f.read('delivery.md'), /happiness|2025-01-01/)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${LEDGER_HEAD}| 2026-12-12 | Glue | cost-save | x | 3h over 2026-12-08..12 | Wren Talbot, 2025-01-01 | [source: s] | r |\n`)
  assert.match(f.run(['log', 'phase', 'close']).stderr, /value ledger row "Glue" in delivery\.md: the acceptance date 2025-01-01 is before the measurement \(2026-12-12\)/)
})

test('a final say on go-live names the signer; a final say on a sub-item does not', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'Noor Abbasi has final say on go-live.\n')
  assert.match(f.run(['debrief', '--smart', notes]).stdout, /signs off:\*\* Noor Abbasi/)
  const g = fixture(t)
  fs.writeFileSync(notes, 'Joel Marsh has final say on rollout to the other depots.\n')
  assert.doesNotMatch(g.run(['debrief', '--smart', notes]).stdout, /signs off:\*\* Joel Marsh/)
})

test('debrief.md says what --date writes and that direct writers use today', () => {
  const doc = fs.readFileSync(path.resolve(__dirname, '../skills/fde/references/debrief.md'), 'utf8')
  assert.match(doc, /`--date` writes that date into the record/)
  assert.match(doc, /If the meeting date itself is sensitive, pass the date of a non-sensitive event, or leave the notes undated/)
  assert.match(doc, /Direct CLI writers such as `fde log decision` without `--date` still use today's date/)
})

// ---------- PR 264 review ----------

test('an undated NO-SHIP or drill FAIL from a debrief still blocks the gates', t => {
  const f = fixture(t)
  evalsWith(f, `## Run 2026-12-01\n${STD_SHIP}`)
  assert.doesNotMatch(f.run(['doctor']).stdout, /NO-SHIP/)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'delivery: Eval receipt: NO-SHIP on retry testing\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  assert.match(f.read('delivery.md'), /- \[undated\] (?:\[@fde\] )?Eval receipt: NO-SHIP on retry testing/)
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /NO-SHIP on retry testing/)
  // A drill FAIL with no date of its own blocks over an older dated PASS;
  // a rehearsal date stated in the entry still counts.
  const g = fixture(t)
  fs.writeFileSync(path.join(g.eng, 'runbook.md'), '# Runbook\n\n- Rollback: rehearsed by Lowri Tate on 2026-12-10: PASS\n- Kill switch: rehearsed by Lowri Tate on 2026-12-10: PASS\n')
  fs.writeFileSync(notes, 'delivery: Rollback: rehearsed by Lowri Tate on 2026-12-01: FAIL\n')
  assert.equal(g.run(['debrief', notes]).status, 0)
  assert.doesNotMatch(g.run(['log', 'phase', 'close']).stderr, /rollback drill/)
  fs.writeFileSync(notes, 'delivery: Rollback drill failed on the staging replica\n')
  assert.equal(g.run(['debrief', notes]).status, 0)
  assert.match(g.read('delivery.md'), /- \[undated\] (?:\[@fde\] )?Rollback drill failed/)
  assert.match(g.run(['log', 'phase', 'close']).stderr, /no passed rollback drill on record/)
})

test('an acceptance of an undated measurement becomes current; dates never cross slices', t => {
  for (const prior of ['', '| 2026-12-16 | Slice A | cost-save | x | 10 min | pending | [source: s] | r |\n']) {
    const f = fixture(t)
    fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${LEDGER_HEAD}${prior}| 2026-12-16 | Slice B | cost-save | x | 3 min | pending | [source: s] | r |\n| undated | Slice A | cost-save | x | 8 min | pending | [source: s] | r |\n`)
    const acc = f.run(['log', 'accept', 'Slice A', 'Hana Ruiz, 2026-12-14', '[source: email 2026-12-14]'])
    assert.equal(acc.status, 0, acc.stderr)
    assert.match(acc.stdout, /measurement date unknown; acceptance date not checked/)
    assert.doesNotMatch(acc.stdout, /still reads as/, prior)
    assert.match(f.read('delivery.md'), /Hana Ruiz 2026-12-14/)
  }
})

test('a history row dated by placement is not an explicit measurement date', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'Kiln alerts|cost-save|x|4 min|Hana Ruiz, 2026-12-14|[source: email 2026-12-14]|r']).status, 0)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'delivery: Kiln alerts|cost-save|x|4 min|pending|pending|r\n')
  const deb = f.run(['debrief', notes])
  assert.equal(deb.status, 0, deb.stderr)
  assert.match(deb.stdout, /current row/)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /is before the measurement/)
})

// ---------- 5.10.6 field run ----------

test('log person with no evidence date writes an undated signal that a later dated debrief outranks', t => {
  const f = fixture(t)
  const out = f.run(['log', 'person', 'Barnaby Quist|Night shift lead|amber|loading bay chat (undated)|wary of alarms'])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, /undated signal: pass --date to date it/)
  assert.match(f.read('stakeholders.md'), /- \[undated\][^\n]*\[signal:amber\] Barnaby Quist/)
  assert.doesNotMatch(f.read('stakeholders.md'), new RegExp(`\\[${new Date().toISOString().slice(0, 10)}\\][^\\n]*Barnaby`))
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'contact: Barnaby Quist happy with the quiet hours [signal:green] [source: night review 2026-12-10]\n')
  const deb = f.run(['debrief', notes, '--date', '2026-12-10'])
  assert.equal(deb.status, 0, deb.stderr)
  assert.doesNotMatch(deb.stdout, /older than the current signal/)
  assert.match(f.run(['prep']).stdout, /Barnaby Quist[^\n]*green|green[^\n]*Barnaby Quist/)
  // An older dated debrief names the current entry and its source.
  fs.writeFileSync(notes, 'contact: Barnaby Quist annoyed by alarms [signal:red] [source: shift chat 2026-12-01]\n')
  const old = f.run(['debrief', notes, '--date', '2026-12-01'])
  assert.match(old.stdout, /older than the current signal; kept as history \(signal dated 2026-12-01; current signal 2026-12-10 green: "[^"]*Barnaby Quist[^"]*night review 2026-12-10/)
})

test('log phase ship warns on an open NO-SHIP decision by the signer, and does not refuse', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'success.md'), '\n**Stakeholder who signs off:** Tadhg Ellery\n')
  assert.equal(f.run(['log', 'decision', 'NO-SHIP until the night handhelds are tested [source: go/no-go chat, Tadhg Ellery]', '--date', '2026-12-01']).status, 0)
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stderr, /warning: decision NO-SHIP on record \("[^"]*NO-SHIP until the night handhelds are tested[^"]*"\); resolve it or record a later decision/)
  const g = fixture(t)
  fs.appendFileSync(path.join(g.eng, 'success.md'), '\n**Stakeholder who signs off:** Tadhg Ellery\n')
  assert.equal(g.run(['log', 'decision', 'no ship until the night test passes [source: go/no-go chat, Tadhg Ellery]', '--date', '2026-12-01']).status, 0)
  assert.equal(g.run(['log', 'decision', 'night test passed; this lifts Tadhg\'s NO-SHIP condition [source: review 2026-12-03, Tadhg Ellery]', '--date', '2026-12-03']).status, 0)
  assert.doesNotMatch(g.run(['log', 'phase', 'ship']).stderr, /decision NO-SHIP on record/)
})

test('log accept warns when the acceptance is far older than the row log date', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'delivery', 'Alerts|cost-save|x|4 min|pending|[source: log]|r']).status, 0)
  const acc = f.run(['log', 'accept', 'Alerts', 'Ada Quell, 2025-01-01', '[source: email 2025-01-01]'])
  assert.equal(acc.status, 0, acc.stderr)
  assert.match(acc.stdout, /acceptance date 2025-01-01 is \d+ days before this row was logged; check the year/)
  const g = fixture(t)
  assert.equal(g.run(['log', 'delivery', 'Alerts|cost-save|x|4 min|pending|[source: log]|r']).status, 0)
  const near = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10)
  assert.doesNotMatch(g.run(['log', 'accept', 'Alerts', `Ada Quell, ${near}`, `[source: email ${near}]`]).stdout, /check the year/)
})

test('an undated hand-written drill FAIL after a dated PASS blocks close, also with the PASS in handoff.md', t => {
  const f = fixture(t)
  const pass = '- Rollback: rehearsed by Linnea Strand on 2026-12-09: PASS\n- Kill switch: rehearsed by Linnea Strand on 2026-12-09: PASS\n'
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), `# Runbook\n\n## Drill log\n\n${pass}\n## Known failure modes\nSymptom: alerts late.\n- Rollback: rehearsed by Linnea Strand: FAIL\n`)
  fs.writeFileSync(path.join(f.eng, 'handoff.md'), '# Handoff\n\n## Rollback\nRollback: rehearsed by Linnea Strand on 2026-12-09: PASS\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /no passed rollback drill on record/)
  // A dated PASS after it in the same file clears it.
  fs.appendFileSync(path.join(f.eng, 'runbook.md'), '- Rollback: rehearsed by Linnea Strand on 2026-12-12: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /rollback drill/)
})

test('log risk takes --date', t => {
  const f = fixture(t)
  const out = f.run(['log', 'risk', 'cold chain alert lag [source: eval 2026-12-01]', '--date', '2026-12-01'])
  assert.equal(out.status, 0, out.stderr)
  assert.match(f.read('risks.md'), /- \[2026-12-01\][^\n]*cold chain alert lag/)
})

test('debrief --smart finds will approve, X\'s call, rests with and owns the go/no-go; a sub-item stays context', t => {
  for (const [line, who] of [
    ['Noor Abbasi will approve the pilot result.', 'Noor Abbasi'],
    ['Noor Abbasi will approve the acceptance.', 'Noor Abbasi'],
    ['It is Ruairi Blackwood\'s call.', 'Ruairi Blackwood'],
    ['The decision rests with Delphine Arkwright.', 'Delphine Arkwright'],
    ['Tadhg Ellery owns the go/no-go.', 'Tadhg Ellery'],
  ]) {
    const f = fixture(t)
    const notes = path.join(f.cwd, 'notes.md')
    fs.writeFileSync(notes, `${line}\n`)
    assert.match(f.run(['debrief', '--smart', notes]).stdout, new RegExp(`signs off:\\*\\* ${who}`), line)
  }
  // Release, go-live and launch approval is release authority: context.
  for (const line of ['The decision rests with Joel Marsh on rollout to the other depots.', 'Joel Marsh will approve the budget.', 'It is Joel Marsh\'s call on the night rota.', 'Joel Marsh will approve the release.', 'Joel Marsh will approve the go-live.', 'It is Joel Marsh\'s call on the launch.']) {
    const f = fixture(t)
    const notes = path.join(f.cwd, 'notes.md')
    fs.writeFileSync(notes, `${line}\n`)
    assert.doesNotMatch(f.run(['debrief', '--smart', notes]).stdout, /signs off:\*\* Joel Marsh/, line)
  }
})

// ---------- PR 266 review ----------

test('a delivery PASS above an undated FAIL report never clears it', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), '# Delivery log\n\n- [2026-12-08] Rollback: rehearsed by Lowri Tate on 2026-12-08: PASS\n\n## Rollback drill\nChange: v2\nResult: FAIL\n')
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n## Drill log\n\n- Rollback: rehearsed by Lowri Tate on 2026-12-10: PASS\n- Kill switch: rehearsed by Lowri Tate on 2026-12-10: PASS\n')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /no passed rollback drill on record/)
  // A dated PASS below the report in the same file clears it.
  fs.appendFileSync(path.join(f.eng, 'delivery.md'), '\n## Delivery notes\n\n- [2026-12-11] Rollback: rehearsed by Lowri Tate on 2026-12-11: PASS\n')
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /rollback drill/)
})

test('a release approver is context; the acceptance owner is the signer', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'Noor Abbasi will approve the release.\nMara Lin signs off on the pilot result.\n')
  const out = f.run(['debrief', '--smart', notes])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, /signs off:\*\* Mara Lin/)
  assert.doesNotMatch(out.stdout, /signs off:\*\* Noor Abbasi/)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  const signer = f.read('success.md').match(/^\*\*Stakeholder who signs off:\*\*(.*)$/m)[1]
  assert.match(signer, /Mara Lin/)
  assert.doesNotMatch(signer, /Noor Abbasi/)
})

test('log person --date dates an undated signal of the same colour, once', t => {
  const f = fixture(t)
  assert.equal(f.run(['log', 'person', 'Pia Rook|Ops lead|green|hallway chat|']).status, 0)
  assert.equal(f.run(['log', 'person', 'Pia Rook|Ops lead|green|hallway chat|', '--date', '2026-12-15']).status, 0)
  assert.equal(f.run(['log', 'person', 'Pia Rook|Ops lead|green|hallway chat|', '--date', '2026-12-15']).status, 0)
  const md = f.read('stakeholders.md')
  assert.equal(md.split('\n').filter(l => /^- \[2026-12-15\][^\n]*\[signal:green\] Pia Rook/.test(l)).length, 1, md)
  assert.equal(f.run(['log', 'contact', 'Pia Rook worried about the rota [source: shift chat 2026-12-10]', '--signal', 'red', '--date', '2026-12-10']).status, 0)
  assert.match(f.run(['prep']).stdout, /Pia Rook[^\n]*green|green[^\n]*Pia Rook/)
})

test('the log phase usage names build', t => {
  const f = fixture(t)
  const out = f.run(['log', 'phase', 'nonsense'])
  assert.equal(out.status, 1)
  assert.match(out.stderr, /build = ship/)
})

// ---------- 5.10.7 field run ----------

const setSigner5107 = (f, name) => {
  const p = path.join(f.eng, 'success.md')
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/^\*\*Stakeholder who signs off:\*\*.*$/m, `**Stakeholder who signs off:** ${name}`))
}

test('the AI scope check reads common model forms, names its trigger, and ignores data, pricing and operating models', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'trust-profile.md'), '\n## AI policy\n\nStatus: permitted-with-review - a vision model reads label photos in the tenant\n')
  const out = f.run(['log', 'phase', 'build'])
  assert.equal(out.status, 1, out.stdout)
  assert.match(out.stderr, /trust-profile\.md: "## AI policy: Status: permitted-with-review - a vision model/)
  fs.appendFileSync(path.join(f.eng, 'success.md'), '\n**AI in scope:** no\n')
  assert.equal(f.run(['log', 'phase', 'ship']).status, 0)
  for (const line of ['OCR reads the delivery notes.', 'A classifier routes each enquiry.', 'The model scores each claim before review.', 'A speech model transcribes the calls.', 'An LLM drafts the replies.', 'Embeddings rank similar cases.', 'An AI agent books the slots.']) {
    const g = fixture(t)
    fs.writeFileSync(path.join(g.eng, 'brief.md'), `# Brief\n\n${line}\n`)
    const res = g.run(['log', 'phase', 'ship'])
    assert.equal(res.status, 1, line)
    assert.match(res.stderr, /AI scope inferred from brief\.md/, line)
  }
  for (const line of ['We update the data model for orders.', 'The pricing model changes in Q1.', 'The new operating model starts in January.']) {
    const g = fixture(t)
    fs.writeFileSync(path.join(g.eng, 'brief.md'), `# Brief\n\n${line}\n`)
    const res = g.run(['log', 'phase', 'ship'])
    assert.equal(res.status, 0, `${line}\n${res.stderr}`)
  }
})

test('ship warns on a failed latest rollback drill and on a release owner NO-SHIP; only SHIP, go or lift clears it', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n## Drill log\n\n- Kill switch: rehearsed by Lowri Tate on 2026-12-10: PASS\n- Rollback: rehearsed by Lowri Tate on 2026-12-10: FAIL\n')
  const out = f.run(['log', 'phase', 'ship'])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stderr, /warning: the latest rollback drill failed \("Rollback: rehearsed by Lowri Tate on 2026-12-10: FAIL"\)/)
  const g = fixture(t)
  setSigner5107(g, 'Tadhg Ellery')
  fs.appendFileSync(path.join(g.eng, 'success.md'), '\n**Release authority:** Dagny Oakhurst approves production releases [source: kickoff 2026-11-05]\n')
  assert.equal(g.run(['log', 'decision', 'NO-SHIP until the rollback drill passes on the staging copy [source: go/no-go chat, Dagny Oakhurst]', '--date', '2026-12-01']).status, 0)
  assert.match(g.run(['log', 'phase', 'ship']).stderr, /decision NO-SHIP on record \("[^"]*rollback drill passes on the staging copy/)
  assert.equal(g.run(['log', 'decision', 'ship date moves to 2026-12-20 if the drill passes [source: call 2026-12-05, Dagny Oakhurst]', '--date', '2026-12-05']).status, 0)
  assert.match(g.run(['log', 'phase', 'ship']).stderr, /decision NO-SHIP on record/)
  assert.equal(g.run(['log', 'decision', 'drill passed; Dagny Oakhurst lifts the NO-SHIP [source: call 2026-12-08, Dagny Oakhurst]', '--date', '2026-12-08']).status, 0)
  assert.doesNotMatch(g.run(['log', 'phase', 'ship']).stderr, /decision NO-SHIP on record/)
})

test('a dated withdrawal decision by the signer that names a slice blocks close and shows as withdrawn', t => {
  const f = fixture(t)
  setSigner5107(f, 'Philippa Grisedale')
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), `${LEDGER_HEAD}| 2026-12-05 | Reorder alerts | cost-save | stockouts down 30% | 34% down | Philippa Grisedale, 2026-12-05 | [source: review 2026-12-05] | stop job |\n`)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /no accepted row/)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'decision: Philippa Grisedale withdraws acceptance of Reorder alerts until the night counts match [source: call 2026-12-10, Philippa Grisedale]\n')
  const dry = f.run(['debrief', '--dry-run', notes, '--date', '2026-12-10'])
  assert.match(dry.stdout, /propose: "Reorder alerts" withdrawn \(decision 2026-12-10\)[^\n]*fde log delivery "<slice>\|<bucket>\|<promised>\|<measured>\|withdrawn\|/)
  assert.equal(f.run(['debrief', notes, '--date', '2026-12-10']).status, 0)
  const close = f.run(['log', 'phase', 'close'])
  assert.equal(close.status, 1)
  assert.match(close.stderr, /value bucket\(s\) in the delivery\.md ledger have no accepted row \(cost-save\)/)
  assert.match(f.run(['status']).stdout, /Reorder alerts[^\n]*withdrawn \(decision 2026-12-10\)/)
  assert.match(f.run(['defend']).stdout, /Reorder alerts[^\n]*withdrawn \(decision 2026-12-10\)/)
  assert.match(f.read('delivery.md'), /Philippa Grisedale, 2026-12-05/)
})

test('a log drill PASS dated today clears an undated debrief FAIL, and the refusal says so', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'delivery: rollback drill on the staging copy: FAIL\n')
  assert.equal(f.run(['debrief', notes]).status, 0)
  const today = new Date().toISOString().slice(0, 10)
  const out = f.run(['log', 'phase', 'close'])
  assert.match(out.stderr, /the FAIL "[^"]*rollback drill on the staging copy: FAIL" has no date - fde log drill rollback --by "<name>" --result PASS --date \d{4}-\d{2}-\d{2} clears it/)
  assert.equal(f.run(['log', 'drill', 'rollback', '--by', 'Lowri Tate', '--result', 'PASS', '--date', today]).status, 0)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /rollback drill/)
  // A PASS dated before the day the FAIL was recorded does not clear it.
  const g = fixture(t)
  assert.equal(g.run(['debrief', notes]).status, 0)
  assert.equal(g.run(['log', 'drill', 'rollback', '--by', 'Lowri Tate', '--result', 'PASS', '--date', '2026-01-05']).status, 0)
  assert.match(g.run(['log', 'phase', 'close']).stderr, /no passed rollback drill on record/)
})

test('a signer name drops its period, 19.11.2026 is a date, and an acceptance by a non-signer says who signs', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'The decision rests with Noor Abbasi.\n')
  assert.match(f.run(['debrief', '--smart', notes]).stdout, /signs off:\*\* Noor Abbasi\n/)
  const g = fixture(t)
  fs.writeFileSync(notes, 'Kickoff 19.11.2026\ndecision: weekly kiln review [source: kickoff]\n')
  const deb = g.run(['debrief', notes])
  assert.equal(deb.status, 0, deb.stderr)
  assert.doesNotMatch(deb.stdout, /ambiguous/)
  assert.match(g.read('decisions.md'), /- \[2026-11-19\][^\n]*weekly kiln review/)
  const h = fixture(t)
  setSigner5107(h, 'Tadhg Ellery')
  fs.writeFileSync(path.join(h.eng, 'delivery.md'), `${LEDGER_HEAD}| 2026-12-08 | Alerts | cost-save | x | 4 min | pending | [source: log] | r |\n`)
  const acc = h.run(['log', 'accept', 'Alerts', 'Ada Quell, 2026-12-10', '[source: email 2026-12-10]'])
  assert.equal(acc.status, 0, acc.stderr)
  assert.match(acc.stdout, /accepted by Ada Quell; signer on record is Tadhg Ellery/)
})

// ---------- PR 268 review ----------

const handCommit268 = (f, msg) => {
  spawnSync('git', ['add', '-A'], { cwd: f.eng })
  const c = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', msg], { cwd: f.eng, encoding: 'utf8' })
  assert.equal(c.status, 0, c.stderr)
}
const LEDGER_268 = `${LEDGER_HEAD}| 2026-12-05 | Reorder alerts | cost-save | stockouts down 30% | 34% down | Philippa Grisedale, 2026-12-05 | [source: review 2026-12-05] | stop job |\n`

test('a report FAIL is dated from the commit that wrote its Result line, not its heading', t => {
  const today = new Date().toISOString().slice(0, 10)
  const f = fixture(t)
  fs.writeFileSync(path.join(f.eng, 'runbook.md'), '# Runbook\n\n## Drill log\n\n- Kill switch: rehearsed by Lowri Tate on 2026-12-10: PASS\n')
  fs.writeFileSync(path.join(f.eng, 'rollback.md'), '# Rollback\n\n## Rollback drill\nChange: v2\nResult: pending\n')
  handCommit268(f, 'report pending')
  assert.equal(f.run(['log', 'drill', 'rollback', '--by', 'Lowri Tate', '--result', 'PASS', '--date', today]).status, 0)
  fs.writeFileSync(path.join(f.eng, 'rollback.md'), '# Rollback\n\n## Rollback drill\nChange: v2\nResult: FAIL\n')
  handCommit268(f, 'report fails')
  assert.match(f.run(['log', 'phase', 'close']).stderr, /no passed rollback drill on record/)
  // A FAIL written before the PASS is cleared by it.
  const g = fixture(t)
  fs.writeFileSync(path.join(g.eng, 'runbook.md'), '# Runbook\n\n## Drill log\n\n- Kill switch: rehearsed by Lowri Tate on 2026-12-10: PASS\n')
  fs.writeFileSync(path.join(g.eng, 'rollback.md'), '# Rollback\n\n## Rollback drill\nChange: v2\nResult: FAIL\n')
  handCommit268(g, 'report fails')
  assert.equal(g.run(['log', 'drill', 'rollback', '--by', 'Lowri Tate', '--result', 'PASS', '--date', today]).status, 0)
  assert.doesNotMatch(g.run(['log', 'phase', 'close']).stderr, /rollback drill/)
})

test('a same-day re-acceptance after a withdrawal decision is the current state', t => {
  const f = fixture(t)
  setSigner5107(f, 'Philippa Grisedale')
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), LEDGER_268)
  handCommit268(f, 'ledger')
  assert.equal(f.run(['log', 'decision', 'Philippa Grisedale withdraws acceptance of Reorder alerts [source: call 2026-12-10, Philippa Grisedale]', '--date', '2026-12-10']).status, 0)
  assert.match(f.run(['log', 'phase', 'close']).stderr, /no accepted row \(cost-save\)/)
  const acc = f.run(['log', 'accept', 'Reorder alerts', 'Philippa Grisedale, 2026-12-10', '[source: email 2026-12-10, Philippa Grisedale]', '--date', '2026-12-10'])
  assert.equal(acc.status, 0, acc.stderr)
  assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /no accepted row/)
  assert.doesNotMatch(f.run(['status']).stdout, /Reorder alerts[^\n]*withdrawn \(decision/)
})

test('a withdrawal counts only when the signer or acceptor is the one who withdraws', t => {
  for (const line of [
    'Philippa Grisedale confirmed that Joel Marsh withdrew his approval of Reorder alerts [source: call 2026-12-10, Philippa Grisedale]',
    'Signer notes that Ops withdrew acceptance of Reorder alerts [source: call 2026-12-10, Philippa Grisedale]',
    'Ops withdrew acceptance of Reorder alerts, per Philippa Grisedale',
  ]) {
    const f = fixture(t)
    setSigner5107(f, 'Philippa Grisedale')
    fs.writeFileSync(path.join(f.eng, 'delivery.md'), LEDGER_268)
    assert.equal(f.run(['log', 'decision', line, '--date', '2026-12-10']).status, 0)
    assert.doesNotMatch(f.run(['log', 'phase', 'close']).stderr, /no accepted row/, line)
  }
})

test('canary: no suggested command copies notes text or shell syntax', t => {
  const f = fixture(t)
  setSigner5107(f, 'Philippa Grisedale')
  fs.writeFileSync(path.join(f.eng, 'delivery.md'), LEDGER_268)
  const notes = path.join(f.cwd, 'notes.md')
  fs.writeFileSync(notes, 'decision: Philippa Grisedale withdraws acceptance of Reorder alerts $(touch canary1) `touch canary2`; touch canary3 [source: $(touch canary4) `id`; rm -rf canary5]\n')
  const dry = f.run(['debrief', '--dry-run', notes, '--date', '2026-12-10'])
  assert.equal(dry.status, 0, dry.stderr)
  const cmd = (dry.stdout.match(/record the row: (fde log delivery [^\n]*)/) || [])[1]
  assert.ok(cmd, dry.stdout)
  assert.doesNotMatch(cmd, /\$\(|`|;|canary/)
  assert.match(cmd, /<slice>/)
  // The AI scan names a repo file in its suggested command.
  const repo = path.join(f.cwd, 'repo'); fs.mkdirSync(repo)
  fs.writeFileSync(path.join(repo, 'a$(id);`x`.js'), 'const r = await openai.chat.completions.create({ model: "gpt-4o" })\n')
  const scan = spawnSync(process.execPath, [path.resolve(__dirname, '../bin/fde.js'), 'scan'], { cwd: repo, encoding: 'utf8', env: { ...process.env, HOME: path.join(f.cwd, '..', 'home'), FDEOPS_ENGAGEMENT: '', FDEOPS_ENGAGEMENTS_ROOT: path.join(f.cwd, '..', 'clients') } })
  const line = (scan.stdout.match(/fde log decision "AI in scope: [^\n]*/) || [''])[0]
  assert.ok(line, scan.stdout + scan.stderr)
  assert.doesNotMatch(line, /\$\(|`|;/)
})
