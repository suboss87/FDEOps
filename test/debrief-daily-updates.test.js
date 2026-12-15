const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-daily-updates-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const home = path.join(root, 'home'); fs.mkdirSync(home)
  const env = { ...process.env, HOME: home, USERPROFILE: home, FDEOPS_ENGAGEMENT: '', FDEOS_ENGAGEMENT: '', FDEOPS_ENGAGEMENTS_ROOT: path.join(root, 'clients') }
  const run = (args, input) => spawnSync(process.execPath, [path.resolve(__dirname, '../bin/fde.js'), ...args], { cwd: root, env, input, encoding: 'utf8', timeout: 15000 })
  assert.equal(run(['resume', '--init', 'bank']).status, 0)
  return { run, eng: path.join(root, 'clients/bank/.fde') }
}
test('one reviewed delivery writes the ledger with unknown acceptance preserved', t => {
  const f = fixture(t)
  const notes = 'delivery: Replay|risk-mitigation|zero duplicates|zero duplicates on staging|pending|[source: transcript:42]|pending\n'
  assert.equal(f.run(['debrief', '--smart'], notes).status, 0)
  assert.match(f.run(['debrief', '--review']).stdout, /Value ledger/)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(fs.readFileSync(path.join(f.eng, 'delivery.md'), 'utf8'), /\| Replay \| risk-mitigation \|/)
  const readout = f.run(['defend']).stdout
  assert.match(readout, /Replay: promised zero duplicates/)
  assert.match(readout, /accepted by pending/)
  // A source-backed repeat leaves the proposal (it is listed, not re-applied).
  const again = f.run(['debrief', '--smart'], notes)
  assert.equal(again.status, 0)
  assert.match(again.stdout, /already in the record were left out of the proposal/)
  assert.doesNotMatch(fs.readFileSync(path.join(f.eng, '.debrief-propose'), 'utf8'), /Replay\|risk-mitigation/)
})

test('smart apply cannot bypass the separate review opportunity or mutate records', t => {
  const f = fixture(t)
  const files = ['context.md', 'decisions.md', 'success.md', 'stakeholders.md']
  const before = files.map(file => fs.readFileSync(path.join(f.eng, file), 'utf8'))
  const result = f.run(['debrief', '--smart', '--apply'], 'decision: bypass review\nsigner: Mara Chen\n')
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /separately|separate/)
  assert.deepEqual(files.map(file => fs.readFileSync(path.join(f.eng, file), 'utf8')), before)
  assert.equal(fs.existsSync(path.join(f.eng, '.debrief-propose')), false)
})

test('review marks an approved-looking decision without a source as CLAIM', t => {
  const f = fixture(t)
  const result = f.run(['debrief', '--smart'], 'decision: Freeze scope [approved: Mara Chen 2026-09-10]\n')
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /decided:[\s\S]*CLAIM - source missing/)
})

test('unknown signer stays a note and does not manufacture sign-off authority', t => {
  const f = fixture(t)
  const before = fs.readFileSync(path.join(f.eng, 'success.md'), 'utf8')
  const proposed = f.run(['debrief', '--smart'], 'signer: pending\n')
  assert.equal(proposed.status, 0, proposed.stderr)
  assert.match(proposed.stdout, /authority missing|not detected/)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.equal(fs.readFileSync(path.join(f.eng, 'success.md'), 'utf8'), before)
  assert.doesNotMatch(fs.readFileSync(path.join(f.eng, 'stakeholders.md'), 'utf8'), /pending signs off/)
  assert.match(fs.readFileSync(path.join(f.eng, 'context.md'), 'utf8'), /signer: pending/)
})

for (const signer of ['customer sponsor signs off', 'Priya might sign off', 'Priya could sign off', 'Priya signs off if the replay passes']) {
  test(`generic or uncertain signer creates no authority: ${signer}`, t => {
    const f = fixture(t)
    const files = ['success.md', 'stakeholders.md']
    const before = files.map(file => fs.readFileSync(path.join(f.eng, file), 'utf8'))
    const proposed = f.run(['debrief', '--smart'], `signer: ${signer}\n`)
    assert.equal(proposed.status, 0, proposed.stderr)
    assert.match(proposed.stdout, /signer authority missing or uncertain/)
    assert.equal(f.run(['debrief', '--apply']).status, 0)
    assert.deepEqual(files.map(file => fs.readFileSync(path.join(f.eng, file), 'utf8')), before)
    assert.ok(fs.readFileSync(path.join(f.eng, 'context.md'), 'utf8').includes(`signer: ${signer}`))
  })
}

test('explicit named signer retains source after sign-off prose is removed', t => {
  const f = fixture(t)
  assert.equal(f.run(['debrief', '--smart'], 'signer: Mara Chen signs off [source: meeting:42]\n').status, 0)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(fs.readFileSync(path.join(f.eng, 'success.md'), 'utf8'), /\*\*Stakeholder who signs off:\*\* Mara Chen \[source: meeting:42\]/)
  assert.match(fs.readFileSync(path.join(f.eng, 'stakeholders.md'), 'utf8'), /Mara Chen \[source: meeting:42\] signs off/)
})
for (const statement of [
  'Jo approves API compatibility only.',
  'Jo signs off on the budget.',
  'Jo has final say on the release.',
  'Finance controller (Jo) approves the budget.',
  'Jo (VP Eng) signs off on API compatibility.',
  'API compatibility is all Jo approves.',
  'Budget approver Jo signs off.',
  'Release manager Jo signs off.',
  'Jo signs off on the acceptance tests for API compatibility only.',
]) {
  test(`scoped approval stays sourced context: ${statement}`, t => {
    const f = fixture(t)
    const files = ['success.md', 'stakeholders.md']
    const before = files.map(file => fs.readFileSync(path.join(f.eng, file), 'utf8'))
    const note = `${statement} [source: meeting:scoped-42]`
    const proposed = f.run(['debrief', '--smart'], note + '\n')
    assert.equal(proposed.status, 0, proposed.stderr)
    const proposal = fs.readFileSync(path.join(f.eng, '.debrief-propose'), 'utf8')
    assert.doesNotMatch(proposal, /^signer:/m)
    assert.ok(proposal.includes(note))
    assert.equal(f.run(['debrief', '--review']).status, 0)
    assert.deepEqual(files.map(file => fs.readFileSync(path.join(f.eng, file), 'utf8')), before)
    assert.equal(f.run(['debrief', '--apply']).status, 0)
    assert.deepEqual(files.map(file => fs.readFileSync(path.join(f.eng, file), 'utf8')), before)
    assert.ok(fs.readFileSync(path.join(f.eng, 'context.md'), 'utf8').includes(note))
  })
}

test('plural acceptance tests retain the sourced signer', t => {
  const f = fixture(t)
  const note = 'Jo signs off on the acceptance tests. [source: meeting:acceptance-42]'
  const proposed = f.run(['debrief', '--smart'], note + '\n')
  assert.equal(proposed.status, 0, proposed.stderr)
  assert.match(fs.readFileSync(path.join(f.eng, '.debrief-propose'), 'utf8'), /^signer: Jo \[source: meeting:acceptance-42\]$/m)
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(fs.readFileSync(path.join(f.eng, 'success.md'), 'utf8'), /\*\*Stakeholder who signs off:\*\* Jo \[source: meeting:acceptance-42\]/)
  assert.ok(fs.readFileSync(path.join(f.eng, 'context.md'), 'utf8').includes(note))
})

test('invalid delivery columns fail before changing records', t => {
  const f = fixture(t); const before = fs.readFileSync(path.join(f.eng, 'delivery.md'), 'utf8')
  assert.notEqual(f.run(['log', 'delivery', 'slice|promise|measured']).status, 0)
  assert.equal(fs.readFileSync(path.join(f.eng, 'delivery.md'), 'utf8'), before)
  assert.notEqual(f.run(['debrief'], 'decision: must not land\ndelivery: slice|promise|measured\n').status, 0)
  assert.doesNotMatch(fs.readFileSync(path.join(f.eng, 'decisions.md'), 'utf8'), /must not land/)
})
test('review is read-only and source replay protects newer next action', t => {
  const f = fixture(t); const notes = 'decision: Freeze scope [source: transcript:42]\nnext: Ask old question\n'
  f.run(['debrief', '--smart'], notes); assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.equal(f.run(['debrief'], 'next: Current agreed task\n').status, 0)
  const smart = f.run(['debrief', '--smart'], notes)
  assert.equal(smart.status, 0)
  // The sourced repeat leaves the proposal; the old next action is skipped on apply.
  assert.match(smart.stdout, /already in the record were left out of the proposal/)
  const proposed = fs.readFileSync(path.join(f.eng, '.debrief-propose'), 'utf8')
  assert.match(f.run(['debrief', '--review']).stdout, /earlier next action/)
  assert.equal(fs.readFileSync(path.join(f.eng, '.debrief-propose'), 'utf8'), proposed)
  const decisions = fs.readFileSync(path.join(f.eng, 'decisions.md'), 'utf8')
  assert.equal(f.run(['debrief', '--apply']).status, 0)
  assert.match(fs.readFileSync(path.join(f.eng, 'context.md'), 'utf8'), /Current agreed task/)
  assert.equal(fs.readFileSync(path.join(f.eng, 'decisions.md'), 'utf8'), decisions)
})

test('pending review refuses raw private lines added during editing', t => {
  const f = fixture(t)
  f.run(['debrief', '--smart'], 'next: Public task\n')
  fs.appendFileSync(path.join(f.eng, '.debrief-propose'), '<private>\nrisk: PRIVATE_REVIEW_SENTINEL\n</private>\n')
  const result = f.run(['debrief', '--review'])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /do not open it with an agent/)
  assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE_REVIEW_SENTINEL/)
})

test('review refuses symlink and nonregular proposal files', t => {
  const f = fixture(t); const proposal = path.join(f.eng, '.debrief-propose')
  const other = path.join(f.eng, 'other.txt'); fs.writeFileSync(other, 'risk: OTHER_CLIENT_SENTINEL\n')
  fs.symlinkSync(other, proposal)
  let result = f.run(['debrief', '--review'])
  assert.notEqual(result.status, 0); assert.doesNotMatch(result.stdout, /OTHER_CLIENT_SENTINEL/)
  fs.unlinkSync(proposal); fs.mkdirSync(proposal)
  result = f.run(['debrief', '--review']); assert.notEqual(result.status, 0)
})
test('review ignores private membership and compares whole statements without writing owner', t => {
  const f = fixture(t); const proposal = path.join(f.eng, '.debrief-propose')
  fs.writeFileSync(path.join(f.eng, 'decisions.md'), '# Decisions\n<private>Freeze scope [source: transcript:42]</private>\n- [2026-09-10] Do not Freeze scope [source: transcript:42]\n')
  fs.writeFileSync(proposal, 'decision: Freeze scope [source: transcript:42]\nsigner: Mara Chen\n')
  fs.rmSync(path.join(f.eng, '.owner'), { force: true })
  const result = f.run(['debrief', '--review'])
  assert.equal(result.status, 0)
  assert.doesNotMatch(result.stdout, /already recorded/)
  assert.equal(fs.existsSync(path.join(f.eng, '.owner')), false)
})

test('review refuses a FIFO without blocking', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t); const proposal = path.join(f.eng, '.debrief-propose')
  assert.equal(spawnSync('mkfifo', [proposal]).status, 0)
  const result = f.run(['debrief', '--review'])
  assert.equal(result.error, undefined)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /not a regular file/)
})


test('direct replay refusal does not claim a nonexistent review was retained', t => {
  const f = fixture(t)
  const notes = 'decision: Keep supported connector [source: meeting:scope]\n'
  assert.equal(f.run(['debrief'], notes).status, 0)
  const before = fs.readFileSync(path.join(f.eng, 'decisions.md'), 'utf8')
  const refused = f.run(['debrief'], notes)
  assert.notEqual(refused.status, 0)
  assert.match(refused.stderr, /no record changes kept/)
  assert.doesNotMatch(refused.stderr, /proposal is retained/)
  assert.equal(fs.existsSync(path.join(f.eng, '.debrief-propose')), false)
  assert.equal(fs.readFileSync(path.join(f.eng, 'decisions.md'), 'utf8'), before)
})
