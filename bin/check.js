#!/usr/bin/env node
/**
 * Operational smoke checks before publish. Run: npm run check
 */
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')
const catalog = require('./skill-catalog')
const { unpinnedDownloads } = require('./cli-pin')
let failed = 0

function fail(msg) {
  console.error('FAIL:', msg)
  failed = 1
}

function ok(msg) {
  console.log('OK:', msg)
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8')
}

const requiredTemplates = [
  'context.md',
  'brief.md',
  'success.md',
  'stakeholders.md',
  'trust-profile.md',
  'reality.md',
  'terrain.md',
  'decisions.md',
  'risks.md',
  'delivery.md',
  'assumptions.md',
]

for (const f of requiredTemplates) {
  const p = path.join(root, 'templates', '.fde', f)
  if (!fs.existsSync(p)) fail(`missing template templates/.fde/${f}`)
  else ok(`template ${f}`)
}

const deadMedia = ['demo.gif', 'demo.sh', 'demo.tape', 'terminal-demo.svg', 'fieldbook-dashboard.png', 'fieldbook-detail.png', 'fieldbook-walkthrough.gif']
for (const name of deadMedia) {
  if (fs.existsSync(path.join(root, 'media', name))) fail(`dead media/${name} must not ship - the recorded session is session.gif`)
}
ok('no staged mock media')

for (const dir of fs.readdirSync(path.join(root, 'skills'))) {
  const skill = path.join(root, 'skills', dir, 'SKILL.md')
  if (!fs.existsSync(skill)) continue
  const body = fs.readFileSync(skill, 'utf8')
  if (!body.includes('## Purpose')) fail(`${dir}/SKILL.md missing ## Purpose`)
  if (dir === 'fde') {
    if (!body.includes('## Principles')) fail(`${dir}/SKILL.md missing ## Principles`)
    continue
  }
  // Task skills replace the shared Principles block with a short preamble that keeps
  // the evidence, privacy and authority rules reachable from every package.
  if (!/^## Before you start$/m.test(body)) fail(`${dir}/SKILL.md missing ## Before you start`)
  if (!/^## When it goes wrong$/m.test(body)) fail(`${dir}/SKILL.md missing ## When it goes wrong`)
  if (!body.includes('`<private>`')) fail(`${dir}/SKILL.md must state the <private> boundary`)
  if (!body.includes('](references/task-context.md)')) fail(`${dir}/SKILL.md must link references/task-context.md`)
}
ok('skills structure')

if (fs.existsSync(path.join(root, 'skills', 'fde', 'archive'))) {
  fail('skills/fde/archive must not exist - unrouted skills are dead code')
} else ok('no archived skill dump')

// v3: one skill + phase references (progressive disclosure)
const requiredReferences = [
  'land.md', 'discover.md', 'audit.md', 'plan.md', 'review.md',
  'rescue.md', 'ship.md', 'poc.md', 'close.md', 'dashboard.md',
  'debrief.md', 'readout.md', 'demo-prep.md',
  'healthcare.md', 'fintech.md', 'gov.md',
  'ai.md', 'eval-pack.md',
]
for (const f of requiredReferences) {
  const p = path.join(root, 'skills', 'fde', 'references', f)
  if (!fs.existsSync(p)) {
    fail(`missing phase reference skills/fde/references/${f}`)
  } else {
    const body = fs.readFileSync(p, 'utf8')
    if (!/## Principles/.test(body)) fail(`references/${f} missing ## Principles`)
  }
}
ok('phase references')

// A method reference teaches by showing one engagement, not by describing a shape:
// every judgment-heavy reference carries a worked example that names the memory
// file the work lands in. Prose-only guidance drifts into advice nobody can apply.
const exampleReferences = [
  'land.md', 'discover.md', 'plan.md', 'ship.md', 'close.md',
  'readout.md', 'who-decides.md', 'three-options.md', 'business-case.md',
  'test-assumptions.md', 'hold-scope.md',
]
for (const f of exampleReferences) {
  const p = path.join(root, 'skills', 'fde', 'references', f)
  if (!fs.existsSync(p)) { fail(`missing method reference skills/fde/references/${f}`); continue }
  const body = fs.readFileSync(p, 'utf8')
  const section = (body.match(/\n## Worked example\n([\s\S]*?)(?=\n## |$)/) || [])[1]
  if (!section) {
    fail(`references/${f} missing ## Worked example`)
  } else if (section.trim().length < 400) {
    fail(`references/${f} worked example is too thin to teach anything`)
  } else if (!/`[a-z-]+\.md`/.test(section)) {
    fail(`references/${f} worked example never names the memory file the work lands in`)
  }
}
ok(`worked examples (${exampleReferences.length} references)`)

const router = read('skills/fde/SKILL.md')
if (!router.includes('memory contract')) fail('SKILL.md must define the memory contract')
// every references/<name>.md the router mentions must exist
const mentioned = [...new Set([...router.matchAll(/references\/([a-z-]+\.md)/g)].map(m => m[1]))]
if (mentioned.length === 0) fail('SKILL.md must dispatch to references/')
for (const refFile of mentioned) {
  if (!fs.existsSync(path.join(root, 'skills', 'fde', 'references', refFile))) {
    fail(`SKILL.md routes to references/${refFile} which does not exist`)
  }
}
ok(`router dispatch (${mentioned.length} reference targets verified) + memory contract`)

// Public names, routed instructions, installation entries and generated docs
// must agree. A task must never be advertised without a usable package.
{
  // Every routing row must parse. A row this misses is a method that could go
  // undocumented for free, so an unparsed row is a hard failure, not a silent skip.
  const routed = new Set()
  const routing = (router.split(/^## Routing[^\n]*$/m)[1] || '').split('**Overlays')[0]
  const methodCell = line => (line.split('|')[2] || '').trim().replace(/\s*\([^)]*\)\s*$/, '')
  for (const line of routing.split('\n')) {
    if (!/^\|/.test(line)) continue
    // A row that names a method but no reference would route that method while
    // nothing requires anyone to document it - shape checks can only police rows
    // they recognise, so name a method here and you must name its reference.
    if (!/references\/[a-z0-9-]+\.md/.test(line)) {
      const orphan = methodCell(line)
      // a method name, not a `-` placeholder (CLI-only rows) or a `---` separator
      if (/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(orphan)) {
        fail(`SKILL.md routes '${orphan}' without naming a reference: ${line.trim().slice(0, 80)}`)
      }
      continue
    }
    // Candidate rows are selected on the reference name in ANY form, then the
    // shape is enforced - a row this cannot read must fail, never be skipped,
    // or a method could go undocumented by being written unusually.
    if (!/`references\/[a-z0-9-]+\.md`/.test(line)) {
      fail(`SKILL.md routing row must name its reference as \`references/<name>.md\`: ${line.trim().slice(0, 80)}`)
      continue
    }
    // | You hear | <method> | <cell mentioning references/*.md> |
    const method = methodCell(line)
    if (!/^[a-z0-9-]+$/.test(method)) {
      fail(`check.js cannot read the method name in a SKILL.md routing row: ${line.trim().slice(0, 80)}`)
      continue
    }
    const entry = catalog.find(item => item.name === method)
    const target = (line.match(/references\/([a-z0-9-]+)\.md/) || [])[1]
    if (entry && entry.method !== target) fail(`Router points ${method} at ${target}, expected ${entry.method}`)
    routed.add(method)
  }
  if (!routed.size) fail('check.js could not parse the SKILL.md routing table')

  // Every routed task is installable and every public entry is reachable.
  const names = new Set(catalog.map(item => item.name))
  for (const name of routed) if (!names.has(name)) fail(`Routed task has no installable skill: ${name}`)
  for (const item of catalog) {
    if (!routed.has(item.name)) fail(`Installable skill has no coordinator route: ${item.name}`)
    if (!router.includes(`references/${item.method}.md`)) fail(`Missing canonical instruction for ${item.name}`)
  }
  if (names.size !== catalog.length || new Set(catalog.map(item => item.method)).size !== catalog.length) fail('Duplicate public skill name or method')
  try { require('./catalog-doc').checkCatalog(); ok('Public catalog matches installable skills') }
  catch (error) { fail(error.message) }

  const refDir = path.join(root, 'skills', 'fde', 'references')
  const reachable = new Set(mentioned)
  for (const file of mentioned) {
    for (const dependency of require('./generate-skills').referencesFor(file.slice(0, -3), refDir)) reachable.add(dependency)
  }
  const extra = fs.readdirSync(refDir).filter(f => f.endsWith('.md') && !reachable.has(f))
  if (extra.length) fail(`unrouted reference file(s) - dead skill: ${extra.join(', ')}`)
  else ok('no unrouted reference files')

  if (/^### Prove\b/m.test(read('skills/fde/SKILL.md'))) {
    fail('SKILL.md must not use Prove as a stage heading - the public stage is Outcome')
  } else ok('SKILL.md stage heading is Outcome')

}

const install = read('bin/install.js')
if (install.includes('scaffoldFdeInProject(process.cwd())')) {
  fail('install.js must not auto-scaffold .fde in customer cwd')
} else if (!install.includes("arg === 'init'")) {
  fail('install.js must support: npx fdeops init <name>')
} else {
  ok('install.js engagement model')
}

if (read('package.json').includes('postinstall')) {
  fail('package.json must not auto-run install on npm postinstall')
} else {
  ok('no surprise postinstall')
}

const readme = read('README.md')
if (readme.includes('media/chat-demo.gif')) {
  if (!readme.includes('media/chat-demo.md') || !/fictional/i.test(readme)) {
    fail('README animation must include a text alternative and fictional-data disclosure')
  } else if (['chat-demo.gif', 'chat-demo.png', 'chat-demo.json', 'chat-demo.md', 'render-chat-demo.py'].some(name => !fs.existsSync(path.join(root, 'media', name)))) {
    fail('chat walkthrough must include rendered assets, text, source and renderer')
  } else ok('README animation has accessible text and reproducible source')
}

const usage = read('docs/USAGE.md')
if (!usage.includes('media/session.gif') || !usage.includes('media/record-session.sh')) {
  fail('docs/USAGE.md must embed media/session.gif and link media/record-session.sh')
} else {
  const gifPath = path.join(root, 'media', 'session.gif')
  const rec = path.join(root, 'media', 'record-session.sh')
  if (!fs.existsSync(gifPath) || fs.statSync(gifPath).size < 50000) fail('media/session.gif missing or too small')
  else if (!fs.existsSync(rec)) fail('media/record-session.sh missing - the recording must be reproducible')
  else if (!fs.existsSync(path.join(root, 'media', 'session.cast'))) fail('media/session.cast missing - keep the source recording next to the gif')
  else ok('recorded session in docs/USAGE.md (gif + reproducible recorder + cast)')
}

// Every repo-relative README link and image must resolve, or the front door 404s.
const brokenLinks = []
for (const m of readme.matchAll(/(?:\]\(|src=")([^)"#\s]+)(?:\)|")/g)) {
  const target = m[1]
  if (/^(https?:|mailto:|#|\/)/.test(target)) continue
  if (!fs.existsSync(path.join(root, target))) brokenLinks.push(target)
}
if (brokenLinks.length) fail(`README links to missing paths: ${brokenLinks.join(', ')}`)
else ok('README links all resolve')

// Validate usable entry points, not a fixed heading order or marketing copy.
// Host-specific commands and advanced setup belong in the linked guides.
for (const target of ['docs/install.md', 'docs/USAGE.md', 'docs/REPO_LAYOUT.md', 'PRIVACY.md']) {
  if (!readme.includes(target)) fail(`README must link its public guide: ${target}`)
}
if (!readme.includes('AI coding agent') || !/FDE|Forward Deployed Engineer/i.test(readme)) {
  fail('README must identify the tool and its intended users')
}
if (!/npx skills add suboss87\/fdeops --skill fde/.test(readme) || !/@fde\s+this is/.test(readme)) {
  fail('README must show skill installation and how to start a client')
}
for (const cmd of ['/brief', '/discover', '/plan', '/ship', '/outcome', '/close', '/debrief', '/prep', '/trust', '/receipts', '/readout']) {
  if (!(readme + usage).includes(cmd)) fail(`Public usage documentation missing slash command ${cmd}`)
}
if (/(^|[^\w/])\/got\b/.test(readme)) fail('README must use /outcome, not /got')
ok('README entry points and documented commands')

if (readme.includes('your-client-repo')) {
  fail('README must not instruct install in customer repo (your-client-repo)')
} else ok('README no customer-repo install')

if (!readme.includes('fde-engagements') || !/fdeops.*resume --init/i.test(readme + read('docs/install.md'))) {
  fail('README must document fde-engagements + init flow')
} else ok('README engagement path')

// The advertised command must name the one skill a field user wants.
// Contributor CLI attack notes live in evals/testing-fieldbook.md, not as a skill.
for (const m of readme.match(/^.*npx skills add .*$/gm) || []) {
  if (!['fde', ...catalog.map(s => s.name)].some(name => new RegExp(`--skill ${name}(?:\\s|$)`).test(m))) {
    fail(`README skills-add command must name a shipped skill: ${m.trim()}`)
  }
}
ok('README skill install commands name a discoverable entry')

// A skill-only install has no fde on the PATH, so the router offers npx. That command
// downloads and runs code: it must name the exact released version, and the agent must
// ask before the first download. An unpinned command runs whatever was published last.
{
  const version = JSON.parse(read('package.json')).version
  const pinned = `npx --yes fdeops@${version}`
  const problems = []
  for (const rel of ['skills/fde/SKILL.md', 'skills/fde/references/task-context.md']) {
    const text = read(rel)
    if (!text.includes(pinned)) problems.push(`${rel} must show \`${pinned}\` (the package.json version) as the CLI fallback`)
    if (!/ask once per session before the first download/.test(text)) problems.push(`${rel} must ask the FDE once per session before the first download`)
  }
  problems.push(...unpinnedDownloads(root, version))
  if (problems.length) {
    problems.forEach(fail)
    console.error(`After a version change: set the version in skills/fde/SKILL.md and skills/fde/references/task-context.md, then run npm run generate:skills. That updates every generated copy listed above.`)
  } else ok(`skill text pins the CLI download to ${version} and asks first`)
}

// The frontmatter description is the only text every host reads before deciding
// to load the skill. If it triggers on "@fde" alone, an FDE who just talks about
// their client gets no memory - so it must carry natural-intent triggers in the
// "Use when …" convention, and @fde must be one of several, never the gate.
{
  const fm = /^---\n([\s\S]*?)\n---/.exec(read('skills/fde/SKILL.md'))
  const desc = fm ? (/^description:[^\S\n]*(.*)$/m.exec(fm[1]) || [])[1] || '' : ''
  const triggers = desc.match(/Use when/g) || []
  if (triggers.length < 4) {
    fail(`SKILL.md description needs several "Use when …" triggers so it fires on intent (found ${triggers.length})`)
  } else if (/Use when the human says @fde or/.test(desc)) {
    fail('SKILL.md description must not gate on @fde - name the client-work intents first')
  }   else ok('SKILL.md description triggers on intent')
}

if (!fs.existsSync(path.join(root, 'docs', 'USAGE.md'))) {
  fail('docs/USAGE.md missing')
} else ok('docs/USAGE.md')

if (!read('docs/install.md').includes('FDEOPS_ENGAGEMENT')) {
  fail('Installation guide must document FDEOPS_ENGAGEMENT')
} else ok('Installation override documented')

const badPhrases = ['team of ten', 'solo 100x', '100x engineer']
for (const phrase of badPhrases) {
  if (readme.toLowerCase().includes(phrase.toLowerCase())) {
    fail(`README must not contain hype phrase: ${phrase}`)
  }
}
if (/docs\/internal|PMF_360/i.test(readme)) {
  fail('README must not link docs/internal or PMF_360')
}
if (/\b(30|31|37)\s+methods\b|\broutes methods\b|\bphase methods\b|\bfield methods\b|\bengagement methods\b/.test(readme)) {
  fail('README must call the catalog skills, not methods')
}
if (/\broutes methods\b|\bphase methods\b|\bengagement methods\b/.test(usage)) {
  fail('docs/USAGE.md must call them skills, not methods')
}
ok('README tone')

if (fs.existsSync(path.join(root, '.codex')) || fs.existsSync(path.join(root, '.opencode'))) {
  fail('.codex/ or .opencode/ must not live at repo root - keep personal agent setup outside the public repository')
} else ok('no root-level experimental stubs')

for (const rel of ['docs/schema.md', 'docs/skills-reference.md', 'PRIVACY.md']) {
  const text = read(rel)
  if (text.includes('your-client-repo') || /scaffold.*project root/i.test(text)) {
    fail(`${rel} contradicts laptop engagement model`)
  }
  if (!text.includes('fde-engagements') && rel !== 'PRIVACY.md') {
    fail(`${rel} should mention fde-engagements default path`)
  }
}
ok('docs aligned with engagement model')

if (!fs.existsSync(path.join(root, 'docs', 'OPERATIONS.md'))) fail('docs/OPERATIONS.md missing')
else ok('docs/OPERATIONS.md')

if (!fs.existsSync(path.join(root, 'docs', 'schema.md'))) fail('docs/schema.md missing')
else ok('docs/schema.md')

if (!fs.existsSync(path.join(root, 'SECURITY.md'))) fail('SECURITY.md missing')
else {
  // A reporting section that only offers GitHub Security Advisories is a dead end
  // whenever private reporting is off for the repo (that page 403s), which is how
  // issue #9 sat unreported. Require a channel that does not depend on a repo setting.
  const sec = read('SECURITY.md')
  if (!/[\w.+-]+@[\w-]+\.[\w.]+/.test(sec)) {
    fail('SECURITY.md must give a reporting channel that works when GitHub private reporting is off (an email address)')
  } else ok('SECURITY.md (reachable reporting channel)')
}

const exampleFiles = ['reality.md', 'decisions.md', 'delivery.md', 'stakeholders.md', 'assumptions.md']
for (const f of exampleFiles) {
  const p = path.join(root, 'examples', 'garvey-payments', '.fde', f)
  if (!fs.existsSync(p)) fail(`examples/garvey-payments/.fde/${f} missing`)
}
ok('examples walkthrough files')

// The examples are the first .fde/ a newcomer reads. They must pass the kit's
// own doctor, or the kit is telling people to do what its showcase does not.
// Tolerated: things a frozen reference copy cannot have (an owner, a memory
// git, a fresh trust signal).
{
  const { spawnSync } = require('child_process')
  const tolerated = /no \.owner|not git-versioned|trust signal is STALE/
  for (const ex of fs.readdirSync(path.join(root, 'examples'))) {
    const eng = path.join(root, 'examples', ex, '.fde')
    if (!fs.existsSync(eng)) continue
    const r = spawnSync(process.execPath, [path.join(root, 'bin', 'fde.js'), 'doctor'], {
      encoding: 'utf8',
      env: { ...process.env, FDEOPS_ENGAGEMENT: eng, HOME: fs.mkdtempSync(path.join(require('os').tmpdir(), 'fdeops-check-')) },
    })
    const issues = (r.stdout || '').split('\n')
      .map(l => l.match(/^\s+\d+\.\s+(.*)$/)).filter(Boolean).map(m => m[1])
      .filter(i => !tolerated.test(i))
    if (issues.length) fail(`examples/${ex} fails its own doctor:\n    - ${issues.join('\n    - ')}`)
    else ok(`examples/${ex} passes fde doctor`)
  }
}

if (fs.existsSync(path.join(root, 'tasks', 'plan.md'))) {
  fail('tasks/plan.md should not be in the public tree; keep work plans outside the repository')
}

if (fs.existsSync(path.join(root, 'patterns'))) {
  fail('patterns/ is deprecated - use skills/ only (overlays live there)')
}

const hook = read('hooks/session-start')
const hookCode = hook.replace(/^[ \t]*#.*$/gm, '')
if (!hook.includes('FDEOPS_ENGAGEMENT')) {
  fail('session-start hook must read FDEOPS_ENGAGEMENT env var')
} else ok('hook FDEOPS_ENGAGEMENT')
if (!hookCode.includes('FDEOPS_ENGAGEMENT="$ENG_DIR" fde resume') ||
    !hookCode.includes('FDEOPS_ENGAGEMENT="$ENG_DIR" node "$FDE_CMD" resume')) {
  fail('session-start must delegate bounded context and triage to resume with its resolved engagement')
}
// Token discipline: SessionStart must not dump the full skill (L1 progressive disclosure).
// Strip comments before scanning for a real `cat …SKILL.md` / BOOTSTRAP inject.
if (/\$\(cat\s+"\$BOOTSTRAP"\)|cat\s+"\$BOOTSTRAP"|cat\s+[^\n]*SKILL\.md/.test(hookCode)) {
  fail('session-start must not cat SKILL.md - inject TRIAGE + bounded context + pointer only')
}
if (hookCode.includes('BOOTSTRAP=')) {
  fail('session-start must not resolve BOOTSTRAP skill path for inject')
}
if (!/plain language with @fde|invoke @fde/.test(hook)) {
  fail('session-start must include a lean @fde / plain-language pointer (not full skill)')
}
// Record-only instructions are conditionally loaded by the coordinator.
const coordinatorBody = read('skills/fde/SKILL.md')
if (!/^## Entry \(every session\)$/m.test(coordinatorBody)) fail('coordinator must retain the session entry heading used by installed adapters')
if (!coordinatorBody.includes('references/record-work.md')) fail('coordinator must link its record-backed work instructions')
const skillBody = coordinatorBody + '\n' + read('skills/fde/references/record-work.md')
if (!skillBody.includes('Human surface vs agent plumbing')) {
  fail('SKILL.md must define human NL surface vs agent CLI plumbing')
}
if (!/never tell the FDE to type|Never tell the FDE to type|never ask the human to type fde/i.test(skillBody)) {
  fail('SKILL.md must forbid asking the human to type fde commands')
}
if (!skillBody.includes('fde prep')) {
  fail('SKILL.md must route walk-in prep to fde prep')
}
if (!skillBody.includes('debrief --smart')) {
  fail('SKILL.md must prefer fde debrief --smart for messy notes')
}
const debriefRef = read('skills/fde/references/debrief.md')
if (!/gate \+ writer|not a brain/i.test(debriefRef) || !/rewrite.*prefix/i.test(debriefRef)) {
  fail('debrief.md must state --smart is a gate (agent rewrites propose with prefixes)')
} else ok('debrief --smart honesty contract')
if (!/existing.*## Next action|never append a second/i.test(skillBody)) {
  fail('SKILL.md must warn against appending a second ## Next action')
} else ok('session-end Next action instruction')
if (!/session digest/i.test(skillBody) || !/Key decisions & why/i.test(skillBody)) {
  fail('SKILL.md memory contract must define session digest (TL;DR / decisions & why → .fde/)')
} else ok('session digest in memory contract')
if (!/transcript/i.test(skillBody) || !/judgment/i.test(skillBody)) {
  fail('SKILL.md must reject transcript dumps in favor of judgment in .fde/')
} else ok('session digest anti-transcript gate')
if (!/\btriage\b/.test(hook)) {
  fail('session-start must still inject TRIAGE')
}
ok('session-start lean inject (no SKILL dump)')

// v3: write-side memory backstop
if (!fs.existsSync(path.join(root, 'hooks', 'session-stop'))) {
  fail('hooks/session-stop missing (write-side memory backstop)')
} else {
  const stopHook = read('hooks/session-stop')
  const stopHookCode = stopHook.replace(/^[ \t]*#.*$/gm, '')
  if (!stopHook.includes('FDEOPS_ENGAGEMENT')) fail('session-stop must resolve FDEOPS_ENGAGEMENT')
  if (!stopHookCode.includes('resolve_fde') || !stopHookCode.includes('command -v fde')) {
    fail('session-stop must resolve PATH fde before plugin copies')
  }
  if (!/FDEOPS_ENGAGEMENT="\$ENG_DIR" (?:fde|node "\$FDE_CMD") capture/.test(stopHookCode)
    && !stopHookCode.includes('run_fde "$FDE_CMD" capture')) {
    fail('session-stop must delegate capture with its resolved engagement')
  }
  ok('session-stop write side')
}
const compactHook = read('hooks/pre-compact')
const compactHookCode = compactHook.replace(/^[ \t]*#.*$/gm, '')
if (!compactHookCode.includes('resolve_fde') || !compactHookCode.includes('command -v fde')) {
  fail('pre-compact must resolve PATH fde before plugin copies')
}
if (!/FDEOPS_ENGAGEMENT="\$ENG_DIR" (?:fde|node "\$FDE_CMD") preserve/.test(compactHookCode)) {
  fail('pre-compact must delegate preserve with its resolved engagement')
}
for (const h of ['session-stop', 'pre-compact']) {
  const body = read('hooks/' + h).replace(/^[ \t]*#.*$/gm, '')
  const contextTarget = /(?:"?\$(?:\{)?CONTEXT_FILE(?:\})?"?|"?\$(?:\{)?ENG_DIR(?:\})?\/context\.md"?)/.source
  const redirectsToContext = new RegExp(`>{1,2}\\s*${contextTarget}`)
  const teesToContext = new RegExp(`\\btee\\b[^\\n]*${contextTarget}`)
  if (redirectsToContext.test(body) || teesToContext.test(body)) {
    fail(`hooks/${h} must not append context.md directly`)
  }
}
ok('mutation hooks delegate CLI writes')
for (const h of ['session-start', 'session-stop', 'pre-compact']) {
  const mode = fs.statSync(path.join(root, 'hooks', h)).mode
  if (!(mode & 0o111)) fail(`hooks/${h} lost its executable bit`)
}
ok('hook exec bits')

// registry-aware hooks: `fde resume --init` binds via <root>/.registry, so every
// hook must consult it or registry-bound users get zero auto-capture. The root
// is FDEOPS_ENGAGEMENTS_ROOT with a ~/fde-engagements default - hooks must use
// the env-aware root (CLI/hook parity), not a hardcoded home path.
for (const h of ['session-start', 'session-stop', 'pre-compact']) {
  const body = read('hooks/' + h)
  if (!/\.registry/.test(body)) fail(`hooks/${h} must consult the workspace registry`)
  if (!body.includes('registry_engagement_dir')) fail(`hooks/${h} missing registry_engagement_dir`)
  if (!body.includes('FDEOPS_ENGAGEMENTS_ROOT')) fail(`hooks/${h} must honor FDEOPS_ENGAGEMENTS_ROOT (CLI/hook root parity)`)
}
ok('hooks registry-aware')

// v3.1: the fde CLI (deterministic core)
if (!fs.existsSync(path.join(root, 'bin', 'fde.js'))) {
  fail('bin/fde.js missing (the deterministic core)')
} else {
  const cliFiles = [
    'bin/fde.js',
    ...fs.readdirSync(path.join(root, 'bin', 'lib'))
      .filter(name => name.endsWith('.js'))
      .map(name => path.join('bin', 'lib', name)),
  ]
  const cliSource = cliFiles.map(read).join('\n')
  for (const sub of ['cmdScan', 'cmdResume', 'cmdLog', 'cmdDebrief', 'cmdIngest', 'cmdReceipts', 'cmdCapture', 'cmdStatus', 'cmdDashboard', 'cmdVault']) {
    if (!cliSource.includes(sub)) fail(`CLI sources missing ${sub}`)
  }
  if (!JSON.parse(read('package.json')).bin.fde) fail('package.json must expose the fde bin')
  if (!read('bin/install.js').includes('fde.js')) fail('install.js must deploy fde.js')
  if (!read('bin/install.js').includes('LIB_SRC')) fail('install.js must deploy bin/lib/')
  if (!read('skills/fde/SKILL.md').includes('fde resume')) fail('SKILL.md must use the CLI for memory ops')
  if (!cliSource.includes('[signal:')) fail('CLI sources must support structured [signal:x] trust tokens')
  if (!cliSource.includes('ASK ON DAY 1')) fail('CLI sources must emit ASK ON DAY 1 questions')
  for (const renderSymbol of ['buildFieldbookHtml', 'dashStyles', 'dashScript', 'FONT_FACE_CSS']) {
    if (!cliSource.includes(renderSymbol)) fail(`CLI sources missing dashboard renderer symbol ${renderSymbol}`)
  }
  if (!read('bin/install.js').includes('FDE_SUBCOMMANDS')) fail('install.js must pass fde subcommands through (npx fdeops scan)')
  ok('fde CLI present and wired')
}
const hooksJson = JSON.parse(read('hooks/hooks.json'))
if (!hooksJson.hooks.SessionEnd) {
  fail('hooks.json must register SessionEnd → session-stop')
} else ok('SessionEnd registered')
if (!read('bin/install.js').includes('session-stop')) {
  fail('install.js must copy session-stop hook')
} else ok('install.js copies session-stop')

const pkg = JSON.parse(read('package.json'))
const plugin = JSON.parse(read('.claude-plugin/plugin.json'))
if (pkg.version !== plugin.version) {
  fail(`version mismatch package.json ${pkg.version} vs plugin ${plugin.version}`)
} else ok('plugin version aligned')
if (plugin.commands !== './.claude/commands' || plugin.skills !== './skills') {
  fail('.claude-plugin/plugin.json must declare skills and commands')
} else {
  for (const cmd of ['brief', 'discover', 'plan', 'ship', 'outcome', 'close', 'debrief', 'prep', 'trust', 'receipts', 'readout']) {
    const rel = `.claude/commands/${cmd}.md`
    const task = catalog.find(item => item.name === cmd)
    if (task) {
      if (!fs.existsSync(path.join(root, 'skills', cmd, 'SKILL.md'))) fail(`Missing command skill: ${cmd}`)
      if (fs.existsSync(path.join(root, rel))) fail(`Duplicate command and task skill: ${cmd}`)
    } else if (!fs.existsSync(path.join(root, rel))) fail(`${rel} missing`)
    else if (!read(rel).includes('@fde')) fail(`${rel} must load @fde`)
  }
  ok('Task commands have one entry; legacy engagement shortcuts load @fde')
}

if (!fs.existsSync(path.join(root, 'mcp', 'fdeops-ingest', 'server.js'))) {
  fail('mcp/fdeops-ingest/server.js missing (ingest MCP sink)')
} else if (!read('mcp/fdeops-ingest/server.js').includes('ingest_stage')) {
  fail('ingest MCP must expose ingest_stage')
} else if (!read('skills/fde/references/ingest.md').includes('stage')) {
  fail('skills/fde/references/ingest.md missing stage contract')
} else if (!fs.existsSync(path.join(root, 'skills', 'fde', 'references', 'connect.md'))) {
  fail('skills/fde/references/connect.md missing')
} else {
  for (const recipe of ['file.md', 'granola.md', 'slack.md', 'notion.md']) {
    if (!fs.existsSync(path.join(root, 'mcp', 'recipes', recipe))) fail(`mcp/recipes/${recipe} missing`)
  }
  if (!read('README.md').includes('mcp/recipes')) fail('README must point at mcp/recipes for connect clarity')
  ok('ingest MCP + connect recipes + skill reference')
}

// Agent Plugins 1.0.0 conformance (agent-plugins.org/specification).
// plugin.json has a closed schema: an illegal field is fatal to the whole plugin,
// and an mcp.json whose $schema version differs from plugin.json silently disables MCP.
const AP_VERSION = '1.0.0'
const AP_PLUGIN_SCHEMA = `https://agent-plugins.org/schemas/${AP_VERSION}/plugin.schema.json`
const AP_MCP_SCHEMA = `https://agent-plugins.org/schemas/${AP_VERSION}/mcp.schema.json`
const AP_MANIFEST_FIELDS = [
  '$schema', 'name', 'version', 'description', 'author',
  'homepage', 'repository', 'license', 'keywords', 'extensions',
]

const apManifest = JSON.parse(read('plugin.json'))
const apUnknown = Object.keys(apManifest).filter(k => !AP_MANIFEST_FIELDS.includes(k))
if (apManifest.$schema !== AP_PLUGIN_SCHEMA) {
  fail(`plugin.json $schema must be ${AP_PLUGIN_SCHEMA}`)
} else if (apUnknown.length) {
  fail(`plugin.json has non-portable field(s) ${apUnknown.join(', ')} - client-specific data belongs under extensions`)
} else if (!/^(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(apManifest.name)) {
  fail(`plugin.json name "${apManifest.name}" violates Agent Plugins name constraints`)
} else if (apManifest.version !== pkg.version) {
  fail(`version mismatch package.json ${pkg.version} vs plugin.json ${apManifest.version}`)
} else ok('agent plugins manifest')

const ingestPkg = JSON.parse(read('mcp/fdeops-ingest/package.json'))
if (ingestPkg.version !== pkg.version) {
  fail(`version mismatch package.json ${pkg.version} vs mcp/fdeops-ingest ${ingestPkg.version}`)
} else ok('ingest package version aligned')
const graphPkg = JSON.parse(read('mcp/fdeops-graph/package.json'))
if (graphPkg.version !== pkg.version) {
  fail(`version mismatch package.json ${pkg.version} vs mcp/fdeops-graph ${graphPkg.version}`)
} else if (/ingest_|writeFile|appendFile|'apply'|'stage'|'log'|'debrief'/.test(read('mcp/fdeops-graph/server.js').split('function bounded')[1] || 'missing')) {
  fail('graph MCP must stay read-only: no write, stage, apply, log or debrief calls')
} else ok('graph MCP package aligned and read-only')

const apMcp = JSON.parse(read('mcp.json'))
const apServers = apMcp.mcpServers || {}
if (apMcp.$schema !== AP_MCP_SCHEMA) {
  fail(`mcp.json $schema must be ${AP_MCP_SCHEMA} (a version mismatch with plugin.json disables MCP)`)
} else if (Object.keys(apMcp).some(k => k !== '$schema' && k !== 'mcpServers')) {
  fail('mcp.json permits only $schema and mcpServers')
} else {
  for (const [name, srv] of Object.entries(apServers)) {
    if (srv.type !== 'stdio') fail(`mcp.json ${name}: fdeops ships stdio servers only (local-only core)`)
    else if (!srv.command || (/[\s/]/.test(srv.command) && !srv.command.startsWith('./'))) {
      fail(`mcp.json ${name}: command must be one executable token or a ./-relative path`)
    } else if ((srv.args || []).some(a => path.isAbsolute(a))) {
      fail(`mcp.json ${name}: args must use \${PLUGIN_ROOT}, never an absolute path`)
    } else if (Object.keys(srv.env || {}).some(k => k === 'PLUGIN_ROOT' || k === 'PLUGIN_DATA')) {
      fail(`mcp.json ${name}: env must not set PLUGIN_ROOT/PLUGIN_DATA (client-supplied)`)
    }
  }
  const ingest = apServers['fdeops-ingest']
  const rootArg = ingest && (ingest.args || []).find(a => String(a).startsWith('${PLUGIN_ROOT}/'))
  const target = rootArg ? String(rootArg).replace('${PLUGIN_ROOT}/', '') : ''
  if (!ingest) fail('mcp.json must declare the fdeops-ingest stdio server')
  else if (!rootArg) fail('mcp.json fdeops-ingest: args must include a ${PLUGIN_ROOT}-relative server path')
  else if (!fs.existsSync(path.join(root, target))) fail(`mcp.json fdeops-ingest points at missing ${target}`)
  else {
    const graph = apServers['fdeops-graph']
    const graphArg = graph && (graph.args || []).find(a => String(a).startsWith('${PLUGIN_ROOT}/'))
    if (!graph || !graphArg || !fs.existsSync(path.join(root, String(graphArg).replace('${PLUGIN_ROOT}/', '')))) fail('mcp.json must declare the read-only fdeops-graph stdio server')
    else ok('agent plugins mcp config')
  }
}

// A manifest that ships only in git and not in the npm tarball is the worst kind of drift.
for (const manifest of ['plugin.json', 'mcp.json']) {
  if (!(pkg.files || []).includes(manifest)) fail(`package.json files must include ${manifest}`)
  else ok(`${manifest} published to npm`)
}

const skillDirs = []
for (const entry of fs.readdirSync(path.join(root, 'skills'))) {
  const dir = path.join(root, 'skills', entry)
  if (!fs.statSync(dir).isDirectory()) continue
  if (!fs.existsSync(path.join(dir, 'SKILL.md'))) fail(`skills/${entry}/ has no SKILL.md - clients skip it`)
  else {
    skillDirs.push(entry)
    ok(`skill ${entry} discoverable`)
  }
}
const expectedSkills = ['fde', ...catalog.map(s => s.name)].sort()
if (JSON.stringify(skillDirs.sort()) !== JSON.stringify(expectedSkills)) fail('Skill directories differ from catalog')
try { require('./generate-skills').generate(true); ok('generated standalone reference closure and freshness') }
catch (error) { fail(error.message) }
try { require('./generate-directory').generate(true); ok('skills-only directory edition is current') }
catch (e) { fail(`skills-only directory edition: ${e.message}`) }

function findSkillMd(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules' || e.name === '.agents') continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) findSkillMd(p, acc)
    else if (e.name === 'SKILL.md') acc.push(path.relative(root, p))
  }
  return acc
}
// The directory edition is generated; its own check above compares every file.
const skillFiles = findSkillMd(root).filter(file => !file.startsWith(path.join(require('./generate-directory').OUT, path.sep)))
const allowedSkills = expectedSkills.map(name => path.join('skills', name, 'SKILL.md')).sort()
if (JSON.stringify(skillFiles.sort()) !== JSON.stringify(allowedSkills)) fail('Unexpected SKILL.md outside public catalog')
else ok('all skill entry points accounted for')

// Every skill has a short guide a field user can scan before choosing it. The
// pages are hand-written, so the gate holds their shape: one page per skill
// folder, the same seven headings in the same order, and a link from the index.
{
  const guideHeadings = ['## Reach for it when', '## Say this', '## What you get', "## It's working if", '## Limits', '## Works with']
  const guideIndex = fs.existsSync(path.join(root, 'docs', 'skills', 'README.md')) ? read('docs/skills/README.md') : ''
  if (!guideIndex) fail('docs/skills/README.md missing - the skill guides need an index')
  for (const name of expectedSkills) {
    const rel = `docs/skills/${name}.md`
    if (!fs.existsSync(path.join(root, rel))) { fail(`${rel} missing - every skill needs a guide page`); continue }
    const lines = read(rel).split('\n')
    const found = lines.filter(line => /^#{1,2} /.test(line))
    if (JSON.stringify(found) !== JSON.stringify([`# ${name}`, ...guideHeadings])) {
      fail(`${rel} must have exactly these headings in order: # ${name}, ${guideHeadings.join(', ')}`)
    }
    if (!guideIndex.includes(`](${name}.md)`)) fail(`docs/skills/README.md does not link ${name}.md`)
  }
  const strayGuides = fs.readdirSync(path.join(root, 'docs', 'skills'))
    .filter(f => f.endsWith('.md') && f !== 'README.md' && !expectedSkills.includes(f.slice(0, -3)))
  if (strayGuides.length) fail(`docs/skills/ has a guide with no skill: ${strayGuides.join(', ')}`)
  ok(`skill guides (${expectedSkills.length} pages, seven headings each)`)
}

if (!fs.existsSync(path.join(root, '.github', 'ISSUE_TEMPLATE', 'bug_report.yml'))) {
  fail('GitHub issue template missing')
} else ok('issue templates')

function findUnicodeDashes(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules' || e.name === '.agents') continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) findUnicodeDashes(p, acc)
    else if (e.name === 'session.cast' || /\.(gif|png|jpe?g|webp|mp4)$/i.test(e.name)) continue // binary media, not prose
    else {
      let t
      try { t = fs.readFileSync(p, 'utf8') } catch { continue }
      if (t.includes('\u2014') || t.includes('\u2013')) acc.push(path.relative(root, p))
    }
  }
  return acc
}
{
  const dashed = findUnicodeDashes(root)
  if (dashed.length) fail(`em/en dashes must be ASCII hyphen: ${dashed.join(', ')}`)
  else ok('no em/en dashes')
}

if (!fs.existsSync(path.join(root, 'CODE_OF_CONDUCT.md'))) {
  fail('CODE_OF_CONDUCT.md missing - GitHub community profile needs it')
} else ok('CODE_OF_CONDUCT.md')

if (!fs.existsSync(path.join(root, '.github', 'PULL_REQUEST_TEMPLATE.md'))) {
  fail('.github/PULL_REQUEST_TEMPLATE.md missing - GitHub community profile needs it')
} else ok('pull request template')

if (!fs.existsSync(path.join(root, '.github', 'ISSUE_TEMPLATE', 'question.md'))) {
  fail('.github/ISSUE_TEMPLATE/question.md missing - community profile needs a markdown template with name/about')
} else {
  const q = read('.github/ISSUE_TEMPLATE/question.md')
  if (!/^---[\s\S]*\nname:/m.test(q) || !/^---[\s\S]*\nabout:/m.test(q)) {
    fail('question.md must have YAML name: and about: so GitHub ticks issue templates')
  } else ok('markdown issue template (name + about)')
}

{
  const mktPath = path.join(root, '.claude-plugin', 'marketplace.json')
  if (!fs.existsSync(mktPath)) fail('.claude-plugin/marketplace.json missing - /plugin marketplace add needs it')
  else {
    const mkt = JSON.parse(read('.claude-plugin/marketplace.json'))
    const plug = (mkt.plugins || [])[0]
    if (mkt.name !== 'fdeops' || !plug || plug.source !== './') {
      fail('marketplace.json must name fdeops and list source ./')
    } else if (!mkt.description && !(mkt.metadata && mkt.metadata.description)) {
      fail('marketplace.json needs a description for the plugin directory')
    } else ok('claude marketplace.json')
  }
}

// Plugin channels. Claude Code, Codex CLI and Copilot CLI all install from the
// same root: the marketplace entry gives the install id (fdeops@fdeops) and the
// manifests give the version each client compares to detect a release.
{
  const mkt = JSON.parse(read('.claude-plugin/marketplace.json'))
  const entry = (mkt.plugins || [])[0] || {}
  const names = [entry.name, plugin.name, apManifest.name]
  if (names.some(n => n !== 'fdeops')) {
    fail(`plugin name must be fdeops in marketplace.json, .claude-plugin/plugin.json and plugin.json (found ${names.join(', ')})`)
  } else if ('version' in entry) {
    fail('marketplace.json plugin entry must not carry a version - plugin.json is the one a release bumps, and a second copy drifts')
  } else if ('category' in plugin || 'tags' in plugin) {
    fail('.claude-plugin/plugin.json: category and tags belong in the marketplace.json entry (claude plugin validate warns otherwise)')
  } else ok('plugin channels share one name and one version source')

  // A manifest for another client must carry the release version. A file added
  // later is checked from the day it lands, so a release cannot forget it.
  const optionalManifests = [
    'gemini-extension.json',
    '.codex-plugin/plugin.json',
    '.plugin/plugin.json',
    '.github/plugin/plugin.json',
  ]
  for (const rel of optionalManifests) {
    if (!fs.existsSync(path.join(root, rel))) continue
    const manifest = JSON.parse(read(rel))
    if (manifest.name !== 'fdeops') fail(`${rel} name must be fdeops`)
    if (manifest.version !== pkg.version) {
      fail(`version mismatch package.json ${pkg.version} vs ${rel} ${manifest.version}`)
    } else ok(`${rel} version aligned`)
  }
  // A Gemini extension at the root would load hooks/hooks.json, which is written
  // for Claude Code (CLAUDE_PLUGIN_ROOT, PreCompact). Move or guard the hooks first.
  if (fs.existsSync(path.join(root, 'gemini-extension.json')) && /CLAUDE_PLUGIN_ROOT/.test(read('hooks/hooks.json'))) {
    fail('gemini-extension.json at the root would load the Claude Code hooks in hooks/hooks.json')
  }

  // docs/install.md is where each agent's native command lives. These are the
  // commands verified against each vendor's CLI or documentation.
  const installDoc = read('docs/install.md')
  const channelCommands = [
    '/plugin marketplace add suboss87/fdeops',
    '/plugin install fdeops@fdeops',
    'claude plugin update fdeops@fdeops',
    'codex plugin marketplace add suboss87/fdeops',
    'codex plugin add fdeops@fdeops',
    'codex plugin marketplace upgrade fdeops',
    'copilot plugin install suboss87/fdeops',
    'copilot plugin update fdeops',
    'gemini skills install https://github.com/suboss87/fdeops.git --path skills/fde',
    'npx skills add suboss87/fdeops --skill fde',
  ]
  const missing = channelCommands.filter(cmd => !installDoc.includes(cmd))
  if (missing.length) fail(`docs/install.md is missing install command(s): ${missing.join(' | ')}`)
  else ok(`install commands for each agent (${channelCommands.length})`)
}

process.exit(failed)
