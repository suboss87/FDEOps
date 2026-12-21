const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { spawnSync } = require('node:child_process')
const { lintHeadlines } = require('../bin/lib/headline-lint')

const fde = path.join(__dirname, '..', 'bin', 'fde.js')
function sandbox() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fdeops-lint-')))
  for (const d of ['home', 'workspace']) fs.mkdirSync(path.join(dir, d))
  return { home: path.join(dir, 'home'), workspace: path.join(dir, 'workspace') }
}
function run(sb, args) {
  const r = spawnSync(process.execPath, [fde, ...args], {
    cwd: sb.workspace,
    env: { ...process.env, HOME: sb.home, USERPROFILE: sb.home, FDEOPS_ENGAGEMENT: '', FDEOS_ENGAGEMENT: '' },
    encoding: 'utf8',
  })
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }
}

test('a sourced headline within 25 words passes', () => {
  const doc = '## Status - 2026-12-18\n**Headline:** Failures now reach the on-call engineer in 12 min, before customers notice (B, delivery.md)\n'
  const r = lintHeadlines(doc)
  assert.equal(r.headlines.length, 1)
  assert.deepEqual(r.headlines[0].issues, [])
})

test('an unsourced number and a long headline both fail', () => {
  const long = 'word '.repeat(26).trim()
  const doc = `## Status - 2026-12-18\n**Headline:** Detection fell to 12 min\n## Exec narrative - 2026-12-19\n**Governing thought:** ${long}\n`
  const r = lintHeadlines(doc)
  assert.equal(r.headlines.length, 2)
  assert.match(r.headlines[0].issues.join(' '), /"12" has no source/)
  assert.match(r.headlines[1].issues.join(' '), /26 words/)
})

test('dates, week numbers and an estimate with its basis are not unsourced numbers', () => {
  const doc = '## Status - 2026-12-18\n**Headline:** By week 3, as of 2026-12-18, the alert saves about 40 hours a month (estimate: 2 analysts x 20 hours)\n'
  assert.deepEqual(lintHeadlines(doc).headlines[0].issues, [])
  const bare = '## Status - 2026-12-18\n**Headline:** The alert saves about 40 hours a month (estimate)\n'
  assert.match(lintHeadlines(bare).headlines[0].issues.join(' '), /"40" has no source/)
})

test('only the newest Status and Exec narrative blocks are checked', () => {
  const doc = '## Status - 2026-12-01\n**Headline:** Old claim of 99 percent\n## Status - 2026-12-18\n**Headline:** Failures reach the right person first (delivery.md)\n'
  const r = lintHeadlines(doc)
  assert.equal(r.headlines.length, 1)
  assert.match(r.headlines[0].section, /2026-12-18/)
})

test('fde lint checks a draft file, masks private text and exits 1 on failure', () => {
  const sb = sandbox()
  const draft = path.join(sb.workspace, 'draft.md')
  fs.writeFileSync(draft, '## Status - 2026-12-18\n**Headline:** Detection fell to 12 min <private>secret-codename</private>\n')
  const r = run(sb, ['lint', draft])
  assert.equal(r.status, 1, r.out)
  assert.match(r.out, /FAIL/)
  assert.doesNotMatch(r.out, /secret-codename/)
  fs.writeFileSync(draft, '## Status - 2026-12-18\n**Headline:** Failures now reach the right person first (delivery.md)\n')
  const ok = run(sb, ['lint', draft])
  assert.equal(ok.status, 0, ok.out)
})

test('fde lint reads delivery.md of the bound engagement', () => {
  const sb = sandbox()
  assert.equal(run(sb, ['resume', '--init', 'Lintco']).status, 0)
  const none = run(sb, ['lint'])
  assert.equal(none.status, 0, none.out)
  assert.match(none.out, /no headline/i)
})

test('a citation covers only the figures before it, not later ones', () => {
  const doc = '## Status - 2026-12-18\n**Headline:** Saves 40 hours a month (estimate: 2 analysts x 20 hours) and cuts errors by 30%\n'
  const issues = lintHeadlines(doc).headlines[0].issues.join(' ')
  assert.match(issues, /"30%" has no source/)
  assert.doesNotMatch(issues, /"40"/)
  const one = '## Status - 2026-12-18\n**Headline:** Detection fell from 4 hours to 12 min (B, delivery.md)\n'
  assert.deepEqual(lintHeadlines(one).headlines[0].issues, [])
})

test('amounts that look like years still need a source', () => {
  for (const h of ['Saves $2000 a month', 'Saved 2025 hours this quarter']) {
    const r = lintHeadlines(`## Status - 2026-12-18\n**Headline:** ${h}\n`)
    assert.ok(r.fails > 0, h)
  }
  const year = lintHeadlines('## Status - 2026-12-18\n**Headline:** Live by Q3 2027 and on plan since 2026\n')
  assert.deepEqual(year.headlines[0].issues, [])
})

test('written dates are not measurements', () => {
  for (const d of ['18 December 2026', 'December 18, 2026', '2026/12/18', '12/18/2026', 'Dec 18']) {
    const r = lintHeadlines(`## Status - 2026-12-18\n**Headline:** The pilot went live on ${d} for the finance team\n`)
    assert.deepEqual(r.headlines[0].issues, [], d)
  }
})
