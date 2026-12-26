'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { agingRisks } = require('../bin/lib/risk-age')

const daysAgo = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)

function fixture(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fde-long-record-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const home = path.join(dir, 'home'), cwd = path.join(dir, 'ws'); fs.mkdirSync(home); fs.mkdirSync(cwd)
  const env = { ...process.env, HOME: home, USERPROFILE: home, FDEOPS_ENGAGEMENT: '', FDEOS_ENGAGEMENT: '', FDEOPS_ENGAGEMENTS_ROOT: path.join(dir, 'clients') }
  const run = (args, input = '') => {
    const r = spawnSync(process.execPath, [path.resolve(__dirname, '../bin/fde.js'), ...args], { cwd, env, encoding: 'utf8', input })
    return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }
  }
  const ok = (args, input) => { const r = run(args, input); assert.equal(r.status, 0, r.out); return r.out }
  ok(['resume', '--init', 'acme'])
  const eng = path.join(dir, 'clients/acme/.fde')
  const file = f => path.join(eng, f)
  return { eng, cwd, env, run, ok, file, read: f => fs.readFileSync(file(f), 'utf8') }
}
const addRiskRow = (f, row) => {
  const rule = '|------|--------|-------|------------|\n'
  assert.ok(f.read('risks.md').includes(rule))
  fs.writeFileSync(f.file('risks.md'), f.read('risks.md').replace(rule, rule + row + '\n'))
}

test('a person who left no longer sets the trust of the client', t => {
  const f = fixture(t)
  f.ok(['log', 'contact', 'Ines Holt leaves the company', '--signal', 'amber', '--date', daysAgo(10)])
  f.ok(['log', 'contact', 'Omar Reyes confirmed the outcome', '--signal', 'green', '--date', daysAgo(8)])
  assert.match(f.ok(['status']), /\[amber /)
  assert.match(f.run(['log', 'person', 'Ines Holt|former sponsor|gone|x|y']).out, /unknown or left/)
  f.ok(['log', 'person', `Ines Holt|former sponsor|left|call ${daysAgo(9)}|replaced by Omar Reyes`])
  const status = f.ok(['status'])
  assert.match(status, /\[green /)
  assert.doesNotMatch(status, /Ines Holt/)
  assert.match(f.ok(['prep', 'review']), /\[left\] Ines Holt/)
  assert.match(f.read('stakeholders.md'), /signal:amber\] Ines Holt leaves/)
})

test('a newer signal outranks an older departure, and only departures read as new', t => {
  const f = fixture(t)
  f.ok(['log', 'contact', 'Ines Holt is worried', '--signal', 'red', '--date', daysAgo(5)])
  f.ok(['log', 'person', `Ines Holt|sponsor|left|note ${daysAgo(9)}|`])
  assert.match(f.ok(['status']), /\[RED /)
  f.ok(['log', 'person', `Ines Holt|sponsor|left|call ${daysAgo(1)}|`])
  assert.match(f.ok(['status']), /\[new /)
})

test('later notes can make an earlier next action current again', t => {
  const f = fixture(t)
  const notes = path.join(f.cwd, 'n.md')
  const apply = (text, date) => { fs.writeFileSync(notes, text + '\n'); return f.ok(['debrief', notes, '--date', date]) }
  apply('next: build the first alert', daysAgo(9))
  apply('next: meet the new sponsor; build the first alert', daysAgo(6))
  apply('next: build the first alert', daysAgo(3))
  assert.match(f.read('context.md'), /## Next action\n\n- build the first alert(?: <!--|\n)/)
  // A replay of the older notes still changes nothing.
  apply('next: meet the new sponsor; build the first alert', daysAgo(6))
  assert.match(f.read('context.md'), /## Next action\n\n- build the first alert(?: <!--|\n)/)
})

test('a withdrawal keeps the values the customer withdrew, not a later measurement', t => {
  const f = fixture(t)
  fs.writeFileSync(f.file('success.md'), f.read('success.md').replace('**Stakeholder who signs off:**', '**Stakeholder who signs off:** Omar Reyes'))
  const row = (measured, date) => f.ok(['log', 'delivery', `Routing|cost-save|61h to 30h|${measured}|pending|[source: export, ${date}]|off`, '--date', date])
  row('27h over 58', daysAgo(12))
  f.ok(['log', 'accept', 'Routing', `Omar Reyes, ${daysAgo(12)}`, `[source: call, ${daysAgo(12)}]`])
  f.ok(['log', 'decision', 'Omar Reyes withdraws acceptance of Routing [source: call]', '--date', daysAgo(10)])
  assert.match(f.ok(['status']), /27h over 58 · withdrawn/)
  row('29h over 83', daysAgo(5))
  f.ok(['log', 'accept', 'Routing', `Omar Reyes, ${daysAgo(4)}`, `[source: call, ${daysAgo(4)}]`])
  const packet = f.ok(['handoff'])
  assert.match(packet, /measured 27h over 58; withdrawn/)
  assert.doesNotMatch(packet, /measured 29h over 83; withdrawn/)
  const status = f.ok(['status'])
  assert.match(status, /29h over 83 · accepted by Omar Reyes/)
  assert.doesNotMatch(status, /conflicting withdrawal/)
})

test('an owned risk keeps its age after tidy removes the duplicate line', t => {
  const f = fixture(t)
  const text = 'Weekend cover rests on one single person'
  f.ok(['log', 'risk', text, '--date', daysAgo(30)])
  addRiskRow(f, `| ${text} | open | Karin Moe | second name |`)
  f.ok(['tidy', '--apply'])
  assert.match(f.read('risks.md'), /tidy dedupe/)
  for (const cmd of ['triage', 'resume']) assert.match(f.ok([cmd]), /aging: 1 open risk\(s\) 14\+ days old - oldest 30d \[owner: Karin Moe\]: Weekend cover/)
  const line = new RegExp(`${text} \\(owner: Karin Moe; open since ${daysAgo(30)}\\)`)
  assert.match(f.ok(['resume']), line)
  assert.match(f.ok(['handoff']), line)
})

test('a tidied date does not age a risk that was retired and raised again', () => {
  const md = ['| Risk | Status | Owner |', '|---|---|---|', '| Vendor limit is not known yet | open | Sam |', '| Old accepted risk stays with us | accepted | Sam |', '', '## Retired',
    '- [2026-10-02] (tidy dedupe) [2026-10-01] [@a] Vendor limit is not known yet',
    '- [2026-10-02] (tidy dedupe) [2026-10-01] [@a] Old accepted risk stays with us',
    '- [2026-10-20] (retired) Vendor limit is not known yet | Sam'].join('\n')
  assert.deepEqual(agingRisks(md, { today: '2026-12-01' }), [])
})

test('a sealed risk is not counted as aging and does not hide a readable one', t => {
  const f = fixture(t)
  f.ok(['log', 'risk', '<private>SEALEDTEXT</private>', '--date', daysAgo(40)])
  assert.doesNotMatch(f.ok(['triage']), /aging:/)
  f.ok(['log', 'risk', 'Access review has no owner', '--date', daysAgo(20)])
  const out = f.ok(['triage'])
  assert.match(out, /aging: 1 open risk\(s\).*oldest 20d.*Access review/)
  assert.doesNotMatch(out + f.ok(['resume']) + f.ok(['handoff']), /SEALEDTEXT/)
})

test('a risk labelled HIGH counts as a high risk', t => {
  const f = fixture(t)
  f.ok(['log', 'risk', 'high volume days are slower'])
  assert.doesNotMatch(f.ok(['triage']), /high risk/)
  f.ok(['log', 'risk', 'HIGH: the vendor changes its API in January'])
  assert.match(f.ok(['triage']), /1 high risk open/)
})

test('receipts and recall skip the copies kept for compaction', t => {
  const f = fixture(t)
  f.ok(['log', 'decision', 'Alerts go to email [source: call]', '--date', daysAgo(20)])
  f.ok(['preserve'])
  assert.match(f.read('context.md'), /context preserved at[\s\S]*Alerts go to email/)
  fs.appendFileSync(f.file('context.md'), '\n## Later\n- Alerts go to email: working note\n')
  for (const cmd of ['receipts', 'recall']) {
    const out = f.ok([cmd, 'Alerts go to email'])
    assert.match(out, /working note/)
    // The query echo aside, the decision shows once and the note once.
    assert.equal(out.match(/Alerts go to email/g).length, 2)
  }
})

test('the handoff packet names decision rights, people and the latest drill', t => {
  const f = fixture(t)
  f.ok(['log', 'person', `Femi Ade|IT lead|unknown|call ${daysAgo(3)}|`])
  fs.writeFileSync(f.file('stakeholders.md'), f.read('stakeholders.md').replace('## Signal history', '## Decision rights\n\n| Decision / responsibility | Person or mechanism | Scope | Source | Status |\n|---|---|---|---|---|\n| Release approval | Femi Ade | production | call | confirmed |\n\n## Signal history'))
  f.ok(['log', 'drill', 'rollback', '--by', 'Karin Moe', '--result', 'PASS'])
  const packet = f.ok(['handoff'])
  assert.match(packet, /- Release approval: Femi Ade \[confirmed\]/)
  assert.match(packet, /- Femi Ade: IT lead/)
  assert.match(packet, /Rollback: rehearsed by Karin Moe on \d{4}-\d{2}-\d{2}: PASS/)
  assert.doesNotMatch(f.ok(['defend']), /People and decision rights/)
})

test('do first names the high risk and never a sealed one; the handoff marks who left', t => {
  const f = fixture(t)
  f.ok(['log', 'risk', '<private>HIGH: merger talks stop the pilot</private>'])
  assert.doesNotMatch(f.ok(['triage']), /merger/)
  f.ok(['log', 'risk', 'HIGH: the settlement feed has no owner'])
  assert.match(f.ok(['triage']), /do first: Review this open risk and confirm its owner: HIGH: the settlement feed has no owner/)
  f.ok(['log', 'person', `Ines Holt|former sponsor|left|call ${daysAgo(9)}|`])
  assert.match(f.ok(['handoff']), /- Ines Holt: former sponsor \(left this work\)/)
})

test('age moves only between lines with the same risk text', () => {
  const md = open => `# Risks\n\n${open}\n\n## Retired\n- [2026-10-20] (tidy dedupe) [2026-10-01] [@me] The data feed from SAP is late\n- [2026-10-20] (tidy dedupe) [2026-10-01] VPN access missing\n- [2026-11-01] (retired) | VPN access missing | high | Raj | open | [reason: granted by IT]\n`
  const aged = line => agingRisks(md(line), { today: '2026-12-26' })
  assert.equal(aged('- [2026-12-26] The data feed from SAP drops currency codes').length, 0)
  assert.equal(aged('- [2026-12-26] VPN access missing').length, 0)
  assert.equal(aged('- [2026-12-26] The data feed from SAP is late')[0].date, '2026-10-01')
})

test('the handoff follows the latest signal about a person, not an old table cell', t => {
  const f = fixture(t)
  f.ok(['log', 'person', `Dana Reed|VP Ops|left|call ${daysAgo(9)}|`])
  assert.match(f.ok(['handoff']), /- Dana Reed: VP Ops \(left this work\)/)
  f.ok(['log', 'contact', 'Dana Reed: back on the project', '--signal', 'green', '--date', daysAgo(2)])
  assert.match(f.ok(['handoff']), /- Dana Reed: VP Ops$/m)
})

test('a departure logged as a contact is committed with its ledger row', t => {
  const f = fixture(t)
  f.ok(['log', 'contact', 'Dana Reed left the company [signal:left]'])
  assert.doesNotMatch(f.ok(['status']), /dirty/)
})

test('a preserved copy ends after its open risks, and later notes stay searchable', () => {
  const { blankPreservedCopies } = require('../bin/lib/context')
  const block = close => `intro\n---\n[fdeops context preserved at 2026-12-01T00:00:00Z]\nRecent decisions (tail):\ncopied one\n---\ncopied two\n\nOpen risks:\n- copied risk\n${close}\n\nZookeeper note\n`
  for (const close of ['---', '']) {
    const out = blankPreservedCopies(block(close))
    assert.doesNotMatch(out, /copied/)
    assert.match(out, /Zookeeper note/)
    assert.equal(out.split('\n').length, block(close).split('\n').length)
  }
})

test('a second departure after a return is recorded', t => {
  const f = fixture(t)
  f.ok(['log', 'person', `Dana Reed|VP Ops|left|call ${daysAgo(9)}|`])
  f.ok(['log', 'contact', 'Dana Reed: back on the project', '--signal', 'green', '--date', daysAgo(5)])
  f.ok(['log', 'person', `Dana Reed|VP Ops|left|call ${daysAgo(1)}|`])
  assert.match(f.ok(['handoff']), /- Dana Reed: VP Ops \(left this work\)/)
  assert.doesNotMatch(f.ok(['status']), /Dana Reed/)
})

test('numbers with different punctuation are different risks', () => {
  const md = '# Risks\n\n- [2026-12-26] Alert after 0-5 seconds\n\n## Retired\n- [2026-10-20] (tidy dedupe) [2026-10-01] Alert after 0.5 seconds\n'
  assert.equal(agingRisks(md, { today: '2026-12-26' }).length, 0)
})

test('an unbound resume lists customer names and nothing else about them', t => {
  const f = fixture(t)
  f.ok(['log', 'contact', 'Omar Reyes is unhappy', '--signal', 'red', '--date', daysAgo(1)])
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-unbound-'))
  t.after(() => fs.rmSync(other, { recursive: true, force: true }))
  const r = spawnSync(process.execPath, [path.resolve(__dirname, '../bin/fde.js'), 'resume'], { cwd: other, env: f.env, encoding: 'utf8' })
  assert.match(r.stdout, /existing: acme/)
  assert.doesNotMatch(r.stdout, /Omar|red|unhappy/)
})
