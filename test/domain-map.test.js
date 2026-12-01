const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { referencesFor } = require('../bin/generate-skills')

test('domain map method ships with discover, integrate and handoff packages', () => {
  for (const method of ['discover', 'integrate', 'close']) {
    assert.ok(referencesFor(method).includes('domain-map.md'), method)
  }
})

test('domain map rows do not satisfy the operating-map gate', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-domain-map-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const eng = path.join(root, '.fde'); fs.mkdirSync(eng)
  fs.writeFileSync(path.join(eng, 'context.md'), '# Context\n**Phase:** plan\n')
  const template = fs.readFileSync(path.resolve(__dirname, '../templates/.fde/terrain.md'), 'utf8')
  assert.match(template, /^## Domain map$/m)
  const header = /^\| Entity \(customer's term\).*\n\|[-|]+\|\n/m
  assert.match(template, header)
  const row = '| Account | Billing account | ERP-ACCT, issued by ERP | ERP | Order | Finance | ops lead 2026-11-01 | confirmed |\n'
  fs.writeFileSync(path.join(eng, 'terrain.md'), template.replace(header, m => m + row))
  const run = () => spawnSync(process.execPath, [path.resolve(__dirname, '../bin/fde.js'), 'doctor'], { cwd: root, env: { ...process.env, HOME: root, FDEOPS_ENGAGEMENT: eng, FDEOPS_ENGAGEMENTS_ROOT: root }, encoding: 'utf8' })
  const out = run()
  assert.match(out.stdout, /empty operating map/)
  assert.doesNotMatch(out.stdout, /duplicate ## /)
})
