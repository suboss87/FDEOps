const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-field-run-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const home = path.join(dir, 'home'), cwd = path.join(dir, 'workspace'); fs.mkdirSync(home); fs.mkdirSync(cwd)
  const env = { ...process.env, HOME: home, USERPROFILE: home, FDEOPS_ENGAGEMENT: '', FDEOS_ENGAGEMENT: '', FDEOPS_ENGAGEMENTS_ROOT: path.join(dir, 'clients') }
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

test('the FDE AI tool policy alone does not put AI in the shipped product', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'trust-profile.md'), '\n## AI policy\nStatus: permitted-with-review (repo only)\nSource: Mara, 2026-12-15\n')
  assert.equal(f.run(['log', 'phase', 'ship']).status, 0)
  assert.doesNotMatch(f.run(['doctor']).stdout, /AI in scope/)
})

test('an AI policy that describes AI in the product still requires an eval receipt', t => {
  const f = fixture(t)
  fs.appendFileSync(path.join(f.eng, 'trust-profile.md'), '\n## AI policy\nStatus: permitted-with-review\nThe shipped triage assistant drafts replies that an agent reviews before sending.\n')
  assert.equal(f.run(['log', 'phase', 'ship']).status, 0)
  assert.match(f.run(['doctor']).stdout, /AI in scope/)
})
