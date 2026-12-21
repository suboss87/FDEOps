const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { spawnSync } = require('node:child_process')
const { agingRisks } = require('../bin/lib/risk-age')

const fde = path.join(__dirname, '..', 'bin', 'fde.js')
function sandbox() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fdeops-age-')))
  for (const d of ['home', 'ws-a', 'ws-b']) fs.mkdirSync(path.join(dir, d))
  return { dir, home: path.join(dir, 'home') }
}
function run(sb, cwd, args) {
  const r = spawnSync(process.execPath, [fde, ...args], {
    cwd: path.join(sb.dir, cwd),
    env: { ...process.env, HOME: sb.home, USERPROFILE: sb.home, FDEOPS_ENGAGEMENT: '', FDEOS_ENGAGEMENT: '', FDEOPS_ENGAGEMENTS_ROOT: '' },
    encoding: 'utf8',
  })
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }
}
function risksFile(sb, slug) {
  return path.join(sb.home, 'fde-engagements', slug, '.fde', 'risks.md')
}
const daysAgo = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)

test('only dated open risks 14+ days old are aging, oldest first', () => {
  const md = [
    '- [2026-11-01] [@Marco] Compliance review stalled',
    '- [2026-11-20] Data residency blocks the US region plan',
    '- [2026-12-15] New risk this week',
    '- [2026-10-01] [x] Old closed risk',
    '- [2026-10-02] retired: no longer applies',
    '- Undated inherited risk',
    '## Retired',
    '- [2026-09-01] Retired long ago',
  ].join('\n')
  const r = agingRisks(md, { today: '2026-12-21' })
  assert.deepEqual(r.map(x => [x.ageDays, x.loggedBy, x.owner]), [[50, 'Marco', ''], [31, '', '']])
  assert.match(r[0].text, /Compliance review/)
})

test('fde triage names the oldest aging risk and its owner', () => {
  const sb = sandbox()
  assert.equal(run(sb, 'ws-a', ['resume', '--init', 'Agingco']).status, 0)
  fs.appendFileSync(risksFile(sb, 'agingco'), `\n- [${daysAgo(30)}] [@Marco] Risk committee review stalled\n- [${daysAgo(2)}] Fresh risk\n`)
  const t = run(sb, 'ws-a', ['triage'])
  assert.equal(t.status, 0, t.out)
  assert.match(t.out, /aging: 1 open risk\(s\) 14\+ days old - oldest 30d \[owner not set\]: Risk committee review stalled/)
  assert.doesNotMatch(t.out, /owner: Marco/)
  assert.doesNotMatch(t.out, /Fresh risk.*aging/)
})

test('fde triage prints no aging line when every risk is recent', () => {
  const sb = sandbox()
  assert.equal(run(sb, 'ws-a', ['resume', '--init', 'Freshco']).status, 0)
  fs.appendFileSync(risksFile(sb, 'freshco'), `\n- [${daysAgo(3)}] Fresh risk\n`)
  assert.doesNotMatch(run(sb, 'ws-a', ['triage']).out, /aging:/)
})

test('a private aging risk never reaches triage output', () => {
  const sb = sandbox()
  assert.equal(run(sb, 'ws-a', ['resume', '--init', 'Privco']).status, 0)
  fs.appendFileSync(risksFile(sb, 'privco'), `\n<private>\n- [${daysAgo(40)}] secret-codename vendor exit\n</private>\n`)
  const out = run(sb, 'ws-a', ['triage']).out
  assert.doesNotMatch(out, /secret-codename/)
})

test('fde status --all ranks a client with aging risks above a quiet one', () => {
  const sb = sandbox()
  assert.equal(run(sb, 'ws-a', ['resume', '--init', 'Alpha']).status, 0)
  assert.equal(run(sb, 'ws-b', ['resume', '--init', 'Beta']).status, 0)
  fs.appendFileSync(risksFile(sb, 'beta'), `\n- [${daysAgo(21)}] Vendor contract unsigned\n`)
  const s = run(sb, 'ws-a', ['status', '--all'])
  assert.equal(s.status, 0, s.out)
  const a = s.out.indexOf(' alpha'), b = s.out.indexOf(' beta')
  assert.ok(a !== -1 && b !== -1 && b < a, s.out)
  assert.match(s.out, /aging: 1 open risk\(s\) 14\+ days old - escalate or retire/)
})

test('fde status --all puts a next action due this week first', () => {
  const sb = sandbox()
  assert.equal(run(sb, 'ws-a', ['resume', '--init', 'Alpha']).status, 0)
  assert.equal(run(sb, 'ws-b', ['resume', '--init', 'Zulu']).status, 0)
  const ctx = path.join(sb.home, 'fde-engagements', 'zulu', '.fde', 'context.md')
  const soon = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
  fs.appendFileSync(ctx, `\n## Next action\n- Send the risk committee pack by ${soon}\n`)
  const s = run(sb, 'ws-a', ['status', '--all'])
  assert.ok(s.out.indexOf(' zulu') < s.out.indexOf(' alpha'), s.out)
  assert.match(s.out, new RegExp(`next action due in 3d \\(${soon}\\)`))
})

test('owner comes from the register table, not from who logged the risk', () => {
  const md = [
    '| Risk | Status | Owner | Mitigation |',
    '|------|--------|-------|------------|',
    '| Vendor contract unsigned | open | Priya | chase legal |',
    '',
    '- [2026-11-01] [@casey] Vendor contract unsigned',
  ].join('\n')
  const r = agingRisks(md, { today: '2026-12-21' })
  assert.equal(r[0].owner, 'Priya')
  assert.equal(r[0].loggedBy, 'casey')
})

test('a backfilled older entry keeps the earliest date', () => {
  const md = '- [2026-12-18] Data residency blocks US plan\n- [2026-11-10] Data residency blocks US plan\n'
  const r = agingRisks(md, { today: '2026-12-21' })
  assert.equal(r.length, 1)
  assert.equal(r[0].date, '2026-11-10')
  assert.equal(r[0].ageDays, 41)
})
