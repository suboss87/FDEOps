const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const installer = path.join(root, 'bin', 'install.js')
const cli = path.join(root, 'bin', 'fde.js')

function sandbox(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-first-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const cwd = path.join(home, 'work')
  fs.mkdirSync(cwd)
  const env = { ...process.env, HOME: home, USERPROFILE: home, FDEOPS_ENGAGEMENTS_ROOT: '', FDEOPS_ENGAGEMENT: '', FDEOS_ENGAGEMENT: '', FDEOPS_FDE: '' }
  const via = entry => (...args) => spawnSync(process.execPath, [entry, ...args], { cwd, env, encoding: 'utf8', timeout: 60000 })
  return { home, cwd, npx: via(installer), fde: via(cli) }
}

test('npx fdeops accepts every command the CLI dispatches', () => {
  const source = fs.readFileSync(cli, 'utf8')
  const dispatch = source.slice(source.lastIndexOf('switch (cmd) {'))
  const verbs = [...dispatch.matchAll(/case '([a-z]+)':/g)].map(m => m[1])
  assert.ok(verbs.includes('lint') && verbs.length > 20)
  const list = fs.readFileSync(installer, 'utf8').match(/const FDE_SUBCOMMANDS = \[([\s\S]*?)\]/)[1]
  for (const verb of verbs) assert.ok(list.includes(`'${verb}'`), `npx fdeops ${verb} must reach the CLI`)
})

test('npx fdeops lint checks a draft file', t => {
  const { cwd, npx } = sandbox(t)
  fs.writeFileSync(path.join(cwd, 'draft.md'), '## Status - 2026-09-10\n\n**Headline:** The alert is ready for your review.\n')
  const out = npx('lint', 'draft.md')
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, /PASS/)
})

test('hints name a command that works for the way the CLI was started', t => {
  const { npx, fde } = sandbox(t)
  for (const args of [['graph', '--gaps'], ['dashboard', '--current'], ['resume'], ['triage'], ['doctor'], ['defend'], ['receipts', 'x']]) {
    const viaNpx = npx(...args)
    assert.equal(viaNpx.status, 2)
    assert.match(viaNpx.stdout + viaNpx.stderr, /npx fdeops@\d+\.\d+\.\d+ resume --init/, args.join(' '))
    const direct = fde(...args)
    assert.match(direct.stdout + direct.stderr, /(?<!npx )\bfde resume --init/, args.join(' '))
    assert.doesNotMatch(direct.stdout + direct.stderr, /npx fdeops/)
  }
  assert.match(npx('resume', '--init', 'client01').stdout, /run npx fdeops@\d+\.\d+\.\d+ setup once/)
})

test('the demo ends with commands that run without a global install', t => {
  const { npx } = sandbox(t)
  const out = npx('demo')
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, /^ {4}npx fdeops@\d+\.\d+\.\d+ resume --init <client-name>$/m)
  assert.match(out.stdout, /npx fdeops@\d+\.\d+\.\d+ demo --clean/)
})

test('an unknown command names the running version and the newest one', t => {
  const { npx } = sandbox(t)
  const out = npx('grpah')
  assert.equal(out.status, 1)
  assert.match(out.stderr, new RegExp(require('../package.json').version.replace(/\./g, '\\.')))
  assert.match(out.stderr, /npx fdeops@latest/)
})

test('a decision with no meeting date stays visible in the readout, handoff and graph', t => {
  const { cwd, fde } = sandbox(t)
  fde('resume', '--init', 'client01')
  fs.writeFileSync(path.join(cwd, 'notes.md'), 'decision: keep the existing connector [source: Priya kickoff]\ndecision: drop the rewrite\n')
  assert.equal(fde('debrief', 'notes.md').status, 0)
  for (const verb of ['defend', 'handoff']) {
    const { stdout } = fde(verb)
    assert.match(stdout, /## Undated decisions/)
    assert.match(stdout, /keep the existing connector \[source: Priya kickoff\] \(decisions\.md:\d+, redacted view\)\n/)
    assert.match(stdout, /drop the rewrite.*\[source missing\]/)
  }
  const about = fde('graph', '--about', 'connector').stdout
  assert.doesNotMatch(about, /NOT IN THE RECORD/)
  assert.match(about, /^ {2}keep the existing connector$/m)
})

test('the readout has no undated section when every decision is dated', t => {
  const { fde } = sandbox(t)
  fde('resume', '--init', 'client01')
  fde('log', 'decision', 'keep the connector [source: Priya, 2026-01-05]')
  assert.doesNotMatch(fde('defend').stdout, /Undated decisions/)
})

test('graph gaps on an empty record say that nothing is recorded yet', t => {
  const { fde } = sandbox(t)
  fde('resume', '--init', 'client01')
  assert.match(fde('graph', '--gaps').stdout, /no structured rows to connect yet/)
})

test('a sourced signer keeps the plain name in the graph', t => {
  const { home, fde } = sandbox(t)
  fde('resume', '--init', 'client01')
  const file = path.join(home, 'fde-engagements', 'client01', '.fde', 'success.md')
  fs.writeFileSync(file, '# Success\n\n**Done when:** Replay a failed settlement; its alert arrives.\n**Stakeholder who signs off:** Priya Shah [source: meeting 2026-09-10]\n')
  const { nodes } = JSON.parse(fde('graph', '--json').stdout)
  assert.ok(nodes.some(n => n.type === 'person' && n.label === 'Priya Shah'), JSON.stringify(nodes))
  assert.ok(!nodes.some(n => /\[source/.test(n.label)))
})

test('no printed hint shows an unfilled command placeholder', t => {
  const { fde } = sandbox(t)
  const { stdout, stderr } = fde('resume', '--bind')
  assert.match(stdout, /nothing - run: (?:npx fdeops@[\d.]+|fde) resume --init/)
  assert.doesNotMatch(stdout + stderr, /\$\{/)
})

test('a command printed through npx names the running version', t => {
  const { version } = require('../package.json')
  const out = spawnSync(process.execPath, [path.resolve(__dirname, '../bin/install.js'), 'resume'], { encoding: 'utf8', cwd: os.tmpdir(), env: { ...process.env, HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'fde-pin-')), FDEOPS_ENGAGEMENT: '', FDEOPS_ENGAGEMENTS_ROOT: fs.mkdtempSync(path.join(os.tmpdir(), 'fde-pin-root-')) } })
  const text = out.stdout + out.stderr
  assert.ok(text.includes(`npx fdeops@${version} `), text)
  assert.doesNotMatch(text, /npx fdeops /)
})

test('masking leaves the pinned package name and still masks every address', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-mask-'))
  const { mask } = require('../bin/lib/masking').createMasking(root)
  assert.equal(mask('run npx fdeops@5.10.9 resume'), 'run npx fdeops@5.10.9 resume')
  for (const address of ['dana@example.com', 'fdeops@example.com', 'fdeops@10.0.0.12', 'ops@5.10.9', 'x.fdeops@5.10.9']) assert.ok(!mask(`mail ${address} now`).includes(address), address)
  fs.rmSync(root, { recursive: true, force: true })
})
