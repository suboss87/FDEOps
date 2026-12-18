const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const { FILES, writeEngagement } = require('./fixtures/graph-engagement')
const graphLib = require('../bin/lib/graph')

const cli = path.resolve(__dirname, '../bin/fde.js')
const server = path.resolve(__dirname, '../mcp/fdeops-graph/server.js')

function sandbox(t, extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-graph-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const eng = writeEngagement(path.join(dir, 'clients', 'acme', '.fde'), extra)
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, FDEOPS_ENGAGEMENTS_ROOT: path.join(dir, 'clients'), FDEOPS_ENGAGEMENT: eng, FDEOS_ENGAGEMENT: '', FDEOPS_FDE: '' }
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, env, encoding: 'utf8', timeout: 15000 })
  return { dir, eng, env, run }
}
function treeHash(dir) {
  const h = crypto.createHash('sha256')
  const walk = d => {
    for (const name of fs.readdirSync(d).sort()) {
      const p = path.join(d, name)
      const st = fs.lstatSync(p)
      h.update(p.slice(dir.length) + ':' + st.size)
      if (st.isDirectory()) walk(p)
      else h.update(fs.readFileSync(p))
    }
  }
  walk(dir)
  return h.digest('hex')
}

test('graph links only structured cells and marks unconfirmed links', t => {
  const { run } = sandbox(t)
  const out = run('graph', '--json')
  assert.equal(out.status, 0, out.stderr)
  const g = JSON.parse(out.stdout)
  const id = label => (g.nodes.find(n => n.label === label) || {}).id
  const edge = (from, rel, to) => g.edges.find(e => e.from === id(from) && e.rel === rel && e.to === id(to))
  assert.equal(g.readOnly, true)
  assert.equal(edge('Invoice extraction', 'accepted by', 'Lena Ortiz').status, 'recorded')
  assert.ok(edge('Keep purchase orders out of the first slice', 'approved by', 'Lena Ortiz'))
  assert.equal(edge('Vendor', 'system of record', 'Procurement suite').status, 'unconfirmed')
  // The AP lead role in the operating map resolves to the stakeholder with that role.
  assert.ok(edge('Invoice without PO number', 'noticed by', 'Raj Patel'))
  // A closed risk is not a node; an unsourced decision stays a claim.
  assert.equal(g.nodes.some(n => n.label === 'Old risk'), false)
  assert.equal(g.nodes.find(n => n.label === 'Use the vendor master as the payee list').status, 'claim')
  // Prose never creates a link: the decision mentions purchase orders, no edge to a term.
  assert.equal(g.edges.some(e => e.from.startsWith('decision:') && e.to.startsWith('entity:')), false)
  const kinds = g.gaps.map(x => x.kind).sort()
  assert.deepEqual(kinds, ['conflict-no-decider', 'domain-no-evidence', 'two-systems'])
})

test('graph output is deterministic', t => {
  const { run } = sandbox(t)
  assert.equal(run('graph', '--json').stdout, run('graph', '--json').stdout)
  assert.equal(run('graph', '--mermaid').stdout, run('graph', '--mermaid').stdout)
})

test('unknown names are flagged, never merged by similarity', t => {
  const decisions = FILES['decisions.md'] + '- [2026-12-08] Freeze the payee list [approved: Lena Ortiz-Brandt 2026-12-08] [source: meeting 2026-12-08]\n- [2026-12-09] Retry rule agreed [approved: Patel 2026-12-09] [source: email 2026-12-09]\n'
  const { run } = sandbox(t, { 'decisions.md': decisions })
  const g = JSON.parse(run('graph', '--json').stdout)
  const outsider = g.nodes.find(n => n.label === 'Lena Ortiz-Brandt')
  assert.equal(outsider.type, 'person')
  assert.equal(outsider.inStakeholders, false)
  // A surname that only one stakeholder carries resolves to that person.
  const raj = g.nodes.find(n => n.label === 'Raj Patel').id
  assert.ok(g.edges.some(e => e.rel === 'approved by' && e.to === raj))
  assert.ok(g.gaps.some(x => x.kind === 'unknown-person' && /Lena Ortiz-Brandt/.test(x.text)))
  const doctor = run('doctor')
  assert.match(doctor.stdout, /not in stakeholders\.md/)
})

test('acronyms, pronouns and placeholders never become people', () => {
  for (const name of ['FDE', 'AP', 'Nobody', 'pending', 'Finance team', 'the finance sponsor']) {
    assert.equal(graphLib.looksLikePerson(name), false, name)
  }
  assert.equal(graphLib.looksLikePerson('Lena Ortiz'), true)
  assert.equal(graphLib.personPart('Dr. Anand Mehta, approved 2026-01-02'), 'Anand Mehta')
})

test('<private> rows never reach the graph, Mermaid, the fieldbook map or the MCP server', t => {
  const secret = 'Zephyrine Quillfeather'
  const stakeholders = FILES['stakeholders.md'].replace('| Raj Patel |', `<private>\n| ${secret} | Board member | resistant | sealed |\n</private>\n| Raj Patel |`)
  const decisions = FILES['decisions.md'] + `<private>- [2026-12-10] Pay Quillcorp early [approved: ${secret} 2026-12-10] [source: meeting 2026-12-10]</private>\n`
  const { run, dir, env } = sandbox(t, { 'stakeholders.md': stakeholders, 'decisions.md': decisions })
  for (const args of [['graph'], ['graph', '--json'], ['graph', '--mermaid'], ['graph', '--about', 'Board member early'], ['doctor']]) {
    const out = run(...args)
    assert.doesNotMatch(out.stdout + out.stderr, /Zephyrine|Quillcorp/, args.join(' '))
  }
  const html = path.join(dir, 'report', 'fb.html')
  assert.equal(run('dashboard', '--current', '--out', html).status, 0)
  assert.doesNotMatch(fs.readFileSync(html, 'utf8'), /Zephyrine|Quillcorp/)
  const req = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'graph_export', arguments: { format: 'json' } } }
  const mcp = spawnSync(process.execPath, [server], { cwd: dir, env, encoding: 'utf8', input: JSON.stringify(req) + '\n', timeout: 15000 })
  assert.equal(mcp.status, 0, mcp.stderr)
  assert.doesNotMatch(mcp.stdout, /Zephyrine|Quillcorp/)
})

test('record text cannot inject Mermaid syntax or fieldbook markup', t => {
  const hostile = 'Vendor"] --> X[<img src=x onerror=alert(1)>'
  const terrain = FILES['terrain.md'].replace('| Invoice | supplier bill |', `| ${hostile} | odd | ID | ERP | | AP team | call 2026-12-01 | confirmed |\n| Invoice | supplier bill |`)
  const { run, dir } = sandbox(t, { 'terrain.md': terrain })
  const mermaid = run('graph', '--mermaid').stdout
  for (const line of mermaid.split('\n').slice(1).filter(Boolean)) {
    assert.match(line, /^ {2}n\d+(?:\S*"[^"]*"\S*| (?:--|-\.) "[^"]*" (?:-->|\.->) n\d+)$/, line)
  }
  assert.doesNotMatch(mermaid, /<img/)
  const html = path.join(dir, 'report', 'fb.html')
  assert.equal(run('dashboard', '--current', '--out', html).status, 0)
  const page = fs.readFileSync(html, 'utf8')
  assert.match(page, /class="fb-map-stage"/)
  assert.match(page, /<script type="application\/json" class="fb-map-data">/)
  assert.doesNotMatch(page.split('class="fb-map-data">')[1].split('<\/script>')[0], /</)
  assert.doesNotMatch(page, /<img src=x/)
})

test('lookup says NOT IN THE RECORD instead of guessing', t => {
  const { run } = sandbox(t)
  const miss = run('graph', '--about', 'KYC screening')
  assert.equal(miss.status, 0)
  assert.match(miss.stdout, /^NOT IN THE RECORD/)
  const hit = run('graph', '--about', 'vendor', '--hops', '2')
  assert.match(hit.stdout, /Procurement suite/)
  assert.equal(run('graph', '--hops', '3', '--about', 'vendor').status, 2)
  assert.equal(run('graph', '--bogus').status, 2)
})

test('an empty record and non-file record slots do not break the graph or doctor', t => {
  const { run, eng } = sandbox(t)
  fs.rmSync(path.join(eng, 'terrain.md'))
  fs.mkdirSync(path.join(eng, 'terrain.md'))
  for (const f of ['stakeholders.md', 'decisions.md', 'delivery.md']) fs.writeFileSync(path.join(eng, f), '')
  const out = run('graph', '--json')
  assert.equal(out.status, 0, out.stderr)
  const g = JSON.parse(out.stdout)
  // With no stakeholder rows, the unnamed signer is the signer check's job, not a graph gap.
  assert.deepEqual(g.gaps, [])
  assert.notEqual(run('doctor').status, null)
})

test('graph MCP is read-only, validates input and leaves the record unchanged', t => {
  const { dir, env, eng } = sandbox(t)
  const before = treeHash(eng)
  const calls = [
    { name: 'graph_overview', arguments: {} },
    { name: 'graph_lookup', arguments: { question: '--json vendor system' } },
    { name: 'graph_lookup', arguments: { question: 'KYC screening' } },
    { name: 'graph_why', arguments: { id: 'entity-2' } },
    { name: 'graph_why', arguments: { id: 'entity-99' } },
    { name: 'graph_gaps', arguments: {} },
    { name: 'graph_export', arguments: { format: 'mermaid' } },
    { name: 'graph_export', arguments: { format: 'exe' } },
    { name: 'graph_lookup', arguments: { question: 'x'.repeat(400) } },
    { name: 'graph_lookup', arguments: { question: 'vendor', engagement: '' } },
    { name: 'ingest_apply', arguments: {} },
  ]
  const input = [{ jsonrpc: '2.0', id: 0, method: 'tools/list' }, ...calls.map((params, i) => ({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params }))]
  const out = spawnSync(process.execPath, [server], { cwd: dir, env, encoding: 'utf8', input: input.map(r => JSON.stringify(r)).join('\n') + '\n', timeout: 30000 })
  assert.equal(out.status, 0, out.stderr)
  const res = out.stdout.trim().split('\n').map(l => JSON.parse(l))
  const tools = res[0].result.tools
  assert.deepEqual(tools.map(x => x.name), ['graph_overview', 'graph_lookup', 'graph_why', 'graph_gaps', 'graph_export'])
  assert.ok(tools.every(x => x.annotations.readOnlyHint === true && x.annotations.destructiveHint === false))
  const text = i => res[i].result.content[0].text
  const isError = i => res[i].result.isError === true
  assert.match(text(1), /ENGAGEMENT GRAPH/)
  assert.match(text(2), /Vendor/)
  assert.match(text(3), /NOT IN THE RECORD/)
  assert.match(text(4), /"relation": "system of record"/)
  assert.ok(isError(5) && /NOT IN THE RECORD/.test(text(5)))
  assert.match(text(6), /gaps?|conflict/i)
  assert.match(text(7), /^flowchart LR/)
  assert.ok(isError(8))
  assert.ok(isError(9))
  assert.ok(isError(10))
  assert.ok(isError(11) && /Unknown tool/.test(text(11)))
  assert.equal(treeHash(eng), before)
})

test('ids are opaque and labels are masked before they are cut', t => {
  const long = 'Call jane.doe@globex-example.com or 415-555-0199 about the approval queue backlog for the northern region ledger'
  const decisions = FILES['decisions.md'] + `- [2026-12-11] ${long} [approved: Mara Quill 2026-12-11] [source: meeting 2026-12-11]\n`
  const { run } = sandbox(t, { 'decisions.md': decisions })
  const json = run('graph', '--json').stdout
  const g = JSON.parse(json)
  assert.ok(g.nodes.every(n => /^[a-z]+-\d+$/.test(n.id)))
  assert.doesNotMatch(json, /jane|globex|415-555|0199/i)
  assert.doesNotMatch(run('graph', '--mermaid').stdout, /jane|globex|415-555/i)
})

test('graph MCP refuses engagements outside the engagements root', t => {
  const { dir, env } = sandbox(t)
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-graph-outside-'))
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }))
  writeEngagement(path.join(outside, '.fde'))
  const calls = [outside, path.join(outside, '.fde'), '../acme', 'acme']
  const input = calls.map((engagement, i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name: 'graph_gaps', arguments: { engagement } } })).join('\n') + '\n'
  const out = spawnSync(process.execPath, [server], { cwd: dir, env, encoding: 'utf8', input, timeout: 30000 })
  const res = out.stdout.trim().split('\n').map(l => JSON.parse(l))
  assert.ok(res[0].result.isError && res[1].result.isError && res[2].result.isError)
  assert.notEqual(res[3].result.isError, true, res[3].result.content[0].text)
})

test('Mermaid labels escape entity syntax', () => {
  assert.equal(graphLib.mermaidLabel('#60;script#62;'), '#35;60;script#35;62;')
})

test('review fixes: unsourced approvals, ledger updates, shared names and roles', t => {
  const stakeholders = FILES['stakeholders.md'].replace('| Raj Patel | AP lead | neutral | runs the queue |', '| Raj Patel | AP lead | neutral | runs the queue |\n| Sam Okafor | AP clerk | neutral | |\n| Sam Reyes | AP clerk | neutral | |')
  const decisions = FILES['decisions.md'] + '- [2026-12-12] Skip the duplicate check [approved: Lena Ortiz 2026-12-12]\n'
  const delivery = FILES['delivery.md'].replace('| 2026-12-07 | Approval routing | cost-save | approvals under 2 days | pending | | | |', '| 2026-12-07 | Approval routing | cost-save | approvals under 2 days | pending | | | |\n| 2026-12-09 | Approval routing | cost-save | approvals under 2 days | 1.5 days on staging | Lena Ortiz, approved 2026-12-10 | run: eval-77 | flag |')
  const terrain = FILES['terrain.md'].replace('| Invoice without PO number | AP lead |', '| Invoice without PO number | AP clerk |')
  const { run } = sandbox(t, { 'stakeholders.md': stakeholders, 'decisions.md': decisions, 'delivery.md': delivery, 'terrain.md': terrain })
  const g = JSON.parse(run('graph', '--json').stdout)
  const node = label => g.nodes.find(n => n.label === label)
  const out = (label, rel) => g.edges.filter(e => e.from === node(label).id && e.rel === rel)
  assert.equal(out('Skip the duplicate check', 'approved by')[0].status, 'unconfirmed')
  assert.equal(node('Approval routing').status, 'accepted')
  assert.ok(node('Sam Okafor') && node('Sam Reyes'))
  assert.equal(node('Sam Okafor').inStakeholders, true)
  const notices = out('Invoice without PO number', 'noticed by').map(e => g.nodes.find(n => n.id === e.to))
  assert.deepEqual(notices.map(n => [n.type, n.label]), [['role', 'AP clerk']])
})

test('graph MCP keeps large exports valid and refuses symlinks out of the root', t => {
  const rows = Array.from({ length: 450 }, (_, i) => `| Term ${i} with a long description of the field | m | id-${i} | ERP | | AP team | call 2026-12-01 | confirmed |`).join('\n')
  const terrain = FILES['terrain.md'].replace('| Invoice | supplier bill |', rows + '\n| Invoice | supplier bill |')
  const { dir, env } = sandbox(t, { 'terrain.md': terrain })
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-graph-link-'))
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }))
  writeEngagement(path.join(outside, '.fde'))
  fs.symlinkSync(outside, path.join(dir, 'clients', 'linked'))
  const input = [
    { name: 'graph_export', arguments: { format: 'json' } },
    { name: 'graph_gaps', arguments: { engagement: 'linked' } },
    { name: 'graph_gaps', arguments: { engagement: path.join(dir, 'clients', 'linked') } },
  ].map((params, i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params })).join('\n') + '\n'
  const out = spawnSync(process.execPath, [server], { cwd: dir, env, encoding: 'utf8', input, timeout: 30000 })
  const res = out.stdout.trim().split('\n').map(l => JSON.parse(l))
  const exported = JSON.parse(res[0].result.content[0].text)
  assert.equal(exported.tooLarge, true)
  assert.ok(res[1].result.isError && res[2].result.isError)
})

test('a team in the terms table stays a team, never an unknown person', t => {
  const terrain = FILES['terrain.md'].replace('| Vendor | Procurement | contracted supplier | |', '| Vendor | Procurement | contracted supplier | |\n| Invoice | Onboarding | intake record | Raj, call 2026-12-01 |')
  const { run } = sandbox(t, { 'terrain.md': terrain })
  const g = JSON.parse(run('graph', '--json').stdout)
  const node = g.nodes.find(n => n.label === 'Onboarding')
  assert.equal(node.type, 'role')
  assert.equal(g.gaps.some(x => x.kind === 'unknown-person'), false)
})

test('a person who decides a conflict and appears in the terms table is one item', t => {
  const terrain = FILES['terrain.md']
    .replace('| Vendor | Procurement | contracted supplier | |', '| Vendor | Procurement | contracted supplier | |\n| Invoice | Denise Varga | the PDF she approves | Raj, call 2026-12-01 |')
    .replace('| Approval limit for urgent invoices | AP lead vs policy doc | |', '| Approval limit for urgent invoices | AP lead vs policy doc | Denise Varga |')
  const { run } = sandbox(t, { 'terrain.md': terrain })
  const g = JSON.parse(run('graph', '--json').stdout)
  const denise = g.nodes.filter(n => n.label === 'Denise Varga')
  assert.equal(denise.length, 1)
  assert.equal(denise[0].type, 'person')
  const means = g.edges.filter(e => e.rel === 'means' && e.to === denise[0].id)
  assert.equal(means.length, 1)
})

// Coverage: a capped table must never read as a complete record.
function assumptionRows(n, last) {
  const rows = []
  for (let i = 1; i <= n; i++) rows.push(`| ${i} | ${i === n && last ? last : `Premise number ${i}`} | FACT | LOW | check | OPEN | |`)
  return '# Assumptions\n\n| # | Assumption | Kind | Blast radius | How we test | Status | Evidence |\n|---|---|---|---|---|---|---|\n' + rows.join('\n') + '\n'
}

for (const n of [0, 499, 500, 501]) {
  test(`graph coverage with ${n} assumption rows`, t => {
    const { run, eng } = sandbox(t, { 'assumptions.md': assumptionRows(n, 'EligibilityHold critical') })
    const before = treeHash(eng)
    const json = JSON.parse(run('graph', '--json').stdout)
    const capped = n > graphLib.MAX_ROWS
    assert.deepEqual(json.coverage, { version: 1, scope: 'structuredRows', rowLimit: graphLib.MAX_ROWS, cappedTables: capped ? ['assumptions.md'] : [], complete: !capped })
    assert.equal(json.summary.byType.assumption || 0, Math.min(n, graphLib.MAX_ROWS))
    const text = run('graph').stdout
    assert.equal(/WARNING: Incomplete/.test(text), capped)
    const gaps = run('graph', '--gaps').stdout
    if (capped) assert.match(gaps.split('\n')[0], /^Incomplete: only the first 500 rows of assumptions\.md/)
    else assert.doesNotMatch(gaps, /Incomplete/)
    assert.equal(treeHash(eng), before, 'graph must not change the record')
  })
}

test('500 and 501 rows give different JSON', t => {
  const a = JSON.parse(sandbox(t, { 'assumptions.md': assumptionRows(500, 'EligibilityHold critical') }).run('graph', '--json').stdout)
  const b = JSON.parse(sandbox(t, { 'assumptions.md': assumptionRows(501, 'EligibilityHold critical') }).run('graph', '--json').stdout)
  assert.notDeepEqual(a.coverage, b.coverage)
})

test('a miss in a capped table is not reported as absent from the record', t => {
  const { run } = sandbox(t, { 'assumptions.md': assumptionRows(501, 'EligibilityHold critical') })
  const text = run('graph', '--about', 'EligibilityHold')
  assert.equal(text.status, 0)
  assert.doesNotMatch(text.stdout, /NOT IN THE RECORD/)
  assert.match(text.stdout, /No match for "EligibilityHold" in the rows checked\. Incomplete/)
  const json = run('graph', '--json', '--about', 'EligibilityHold')
  const parsed = JSON.parse(json.stdout)
  assert.equal(parsed.matches, 0)
  assert.equal(parsed.coverage.complete, false)
})

test('a filtered hit and a complete miss keep their existing output', t => {
  const { run } = sandbox(t)
  assert.match(run('graph', '--about', 'zzqx').stdout, /^NOT IN THE RECORD/)
  const miss = JSON.parse(run('graph', '--json', '--about', 'zzqx').stdout)
  assert.equal(miss.matches, 0)
  assert.equal(miss.coverage.complete, true)
  const hit = JSON.parse(run('graph', '--json', '--about', 'Vendor').stdout)
  assert.ok(hit.nodes.length > 0)
  assert.equal(hit.coverage.complete, true)
})

test('the fieldbook map and MCP export carry the coverage warning', t => {
  const { run, dir, env } = sandbox(t, { 'assumptions.md': assumptionRows(501, 'EligibilityHold critical') })
  const html = path.join(dir, 'report', 'fb.html')
  assert.equal(run('dashboard', '--current', '--out', html).status, 0)
  assert.match(fs.readFileSync(html, 'utf8'), /Incomplete map: only the first 500 rows of assumptions\.md/)
  const req = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'graph_export', arguments: { format: 'json' } } }
  const mcp = spawnSync(process.execPath, [server], { cwd: dir, env, encoding: 'utf8', input: JSON.stringify(req) + '\n', timeout: 15000 })
  assert.equal(mcp.status, 0, mcp.stderr)
  const payload = JSON.parse(JSON.parse(mcp.stdout.trim().split('\n').pop()).result.content[0].text)
  assert.equal(payload.coverage.complete, false)
  assert.equal(payload.tooLarge, true, 'a 501-row graph exceeds the MCP response size, so this checks the oversize branch')
})

test('coverage advice never tells the user to split a table, and names the risk owner table', t => {
  const { run } = sandbox(t, { 'assumptions.md': assumptionRows(501, 'EligibilityHold critical') })
  const text = run('graph').stdout
  assert.doesNotMatch(text, /Split/)
  assert.match(text, /keep one table per file/)
  const risks = '# Risks\n\n| Risk | Owner | Status |\n|---|---|---|\n' + Array.from({ length: 501 }, (_, i) => `| Hazard ${i + 1} | Ops | closed |`).join('\n') + '\n'
  const cov = JSON.parse(sandbox(t, { 'risks.md': risks }).run('graph', '--json').stdout).coverage
  assert.ok(cov.cappedTables.includes('the risk owner table in risks.md'), JSON.stringify(cov))
})
