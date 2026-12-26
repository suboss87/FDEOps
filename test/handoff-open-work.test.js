'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

function fixture(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fde-open-work-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  for (const d of ['home', 'ws']) fs.mkdirSync(path.join(dir, d))
  const env = { ...process.env, HOME: path.join(dir, 'home'), USERPROFILE: path.join(dir, 'home'), FDEOPS_ENGAGEMENT: '', FDEOS_ENGAGEMENT: '', FDEOPS_ENGAGEMENTS_ROOT: path.join(dir, 'clients') }
  const run = (...args) => spawnSync(process.execPath, [path.resolve(__dirname, '../bin/fde.js'), ...args], { cwd: path.join(dir, 'ws'), env, encoding: 'utf8' })
  assert.equal(run('resume', '--init', 'acme').status, 0)
  return { run, file: f => path.join(dir, 'clients/acme/.fde', f) }
}

test('an empty record says what the next person still needs', t => {
  const out = fixture(t).run('handoff').stdout
  assert.match(out, /### Missing for the next person\n- access: .*\n- build state: .*\n- commitments: /)
})

test('the handoff carries the checkpoint, open promises and questions, without private text', t => {
  const f = fixture(t)
  fs.appendFileSync(f.file('context.md'), '\n## Implementation checkpoint\nBranch retry-guard at 1a2b3c4 in staging; 14 checks pass; the timeout case is half done.\n<private>vault path alpha</private>\n\n## Commitments\n- [ ] We owe Dana the replay report; due: 2026-01-05\n- [x] Old promise\n\n## Open questions\n- [ ] unknown - ask: who grants production read access\n')
  fs.writeFileSync(f.file('handoff.md'), '# Handoff\n\n## Next person\n\n| System | Grant | Approver |\n|---|---|---|\n| Staging | read | Raj |\n')
  const out = f.run('handoff').stdout
  assert.match(out, /retry-guard at 1a2b3c4/)
  assert.match(out, /We owe Dana the replay report.*past recorded due/)
  assert.match(out, /who grants production read access/)
  assert.doesNotMatch(out, /vault path alpha|Old promise|Missing for the next person/)
  assert.doesNotMatch(f.run('defend').stdout, /Open work/)
})

test('grants to revoke do not count as access for the next person, and the next list does not block close', t => {
  const f = fixture(t)
  fs.writeFileSync(f.file('handoff.md'), '# Handoff\n\n## Access\n\n| Grant | Who revokes | Status |\n|---|---|---|\n| Staging | Raj | revoked 2026-12-01, login fails |\n\n## Next person\n\n| System | Grant | Approver |\n|---|---|---|\n')
  assert.match(f.run('handoff').stdout, /- access: /)
  fs.appendFileSync(f.file('handoff.md'), '| Staging | read | Raj |\n')
  assert.doesNotMatch(f.run('handoff').stdout, /- access: /)
  assert.doesNotMatch(f.run('log', 'phase', 'close').stderr, /access or grant row/)
})

test('a small packet keeps the missing list', t => {
  const f = fixture(t)
  fs.appendFileSync(f.file('context.md'), '\n## Commitments\n' + Array.from({ length: 12 }, (_, i) => `- [ ] promise ${i} ${'detail '.repeat(40)}`).join('\n') + '\n')
  fs.writeFileSync(f.file('trust-profile.md'), '# Trust profile\n' + 'policy line\n'.repeat(300))
  assert.match(f.run('handoff', '--max-bytes', '4096').stdout, /### Missing for the next person\n- access: /)
})
