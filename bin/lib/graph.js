'use strict'

// Engagement graph: a derived, read-only view of the .fde/ record.
//
// The Markdown files stay the source of truth. This module only connects facts
// that the record already states in structured places (table cells, approval
// stamps, source tags). It never infers a link from prose, never merges two
// names by similarity, and never writes. Edges that rest on an unconfirmed
// cell are marked "unconfirmed"; nothing here establishes that a fact is true.

const { clipAliasSafe } = require('./context')

const TYPES = ['outcome', 'person', 'role', 'decision', 'deliverable', 'risk', 'assumption', 'exception', 'entity', 'term', 'conflict', 'system', 'evidence']

const EMPTY_CELL = /^(?:|-+|-|n\/?a|none|not stated|unknown|tbd|pending|\?+)$/i
const UNCONFIRMED = /\b(?:reading|conflict|open|unconfirmed|unverified|assumed|stated|claim(?:ed)?|pending|tbd|proposed|testing)\b|\?/i

function clean(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
}
function present(value) {
  const text = clean(value).replace(/[*_`]/g, '')
  return text && !EMPTY_CELL.test(text) ? text : ''
}
function short(value, max = 96) {
  const text = clean(value)
  return text.length > max ? clipAliasSafe(text, max - 1).trimEnd() + '...' : text
}
function slug(value) {
  return clean(value).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item'
}

// A cell such as "Priya Shah, approved 2026-09-10" names Priya Shah. Keep the
// name part only; dates and approval words are not part of an identity.
function personPart(value) {
  return clean(value)
    .replace(/^(?:dr|mr|mrs|ms|prof)\.?\s+/i, '')
    .split(/\s*(?:,|;|:|\(|\.\s|\s-\s|\s\u2013\s|\s\u2014\s)\s*/)[0]
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, '')
    .replace(/\b(?:approved|accepted|signed(?: off)?|confirmed|by|on)\b/gi, '')
    .replace(/[*_`]/g, '')
    .trim()
}
// A personal name has at least one capitalised word and no role vocabulary.
// "the finance sponsor" is a role, not a person; it stays a role node.
const ROLE_WORDS = /\b(?:the|team|lead|leads|manager|owner|sponsor|controller|director|head|ops|operations|finance|procurement|legal|security|it|engineering|platform|support|desk|board|committee|customer|client|vendor|department|group|office|officer|analyst|admin|administrator|architect|engineer|steering|accounts?|payable|receivable|ap|ar)\b/i
const NOT_A_PARTY = /^(?:nobody|no one|none|pending|tbd|unknown|unassigned|n\/a|we|us|me|you|they|them|self)$/i
function looksLikePerson(name) {
  const text = clean(name)
  if (!text || text.length > 48 || /\d/.test(text) || NOT_A_PARTY.test(text)) return false
  // Acronyms (FDE, AP, CFO) name a role or a team, not a person.
  if (/^\p{Lu}{2,}$/u.test(text.replace(/[^\p{L}]/gu, ''))) return false
  if (ROLE_WORDS.test(text)) return false
  return /^\p{Lu}[\p{L}'’.-]+(?:\s+\p{Lu}[\p{L}'’.-]*){0,3}$/u.test(text)
}

function createGraph(mask = text => text) {
  const nodes = new Map()
  const edges = new Map()
  function node(type, label, attrs = {}) {
    // Mask first, cut second: a cut can split an email or phone number so the
    // masking pattern no longer matches it.
    const text = short(mask(clean(label)), 140)
    if (!text) return ''
    const key = attrs.key || slug(text)
    const id = `${type}:${key}`
    const prev = nodes.get(id)
    if (prev) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'key' || v === undefined || v === '' || v === null) continue
        if (k === 'files') prev.files = [...new Set([...prev.files, ...v])].sort()
        else if (k === 'roles') prev.roles = [...new Set([...(prev.roles || []), ...v])].sort()
        else if (prev[k] === undefined || prev[k] === '') prev[k] = v
      }
      return id
    }
    const { key: _k, files = [], ...rest } = attrs
    const extra = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, typeof v === 'string' ? short(mask(clean(v)), 140) : v]))
    nodes.set(id, { id, type, label: text, files: [...new Set(files)].sort(), ...extra })
    return id
  }
  function edge(from, rel, to, attrs = {}) {
    if (Array.isArray(to)) { to.forEach(t => edge(from, rel, t, attrs)); return }
    if (!from || !to || from === to) return
    const id = `${from} ${rel} ${to}`
    const prev = edges.get(id)
    const status = attrs.status === 'unconfirmed' ? 'unconfirmed' : 'recorded'
    if (prev) {
      if (prev.status === 'unconfirmed' && status === 'recorded') prev.status = 'recorded'
      return
    }
    edges.set(id, { from, rel, to, file: attrs.file || '', status, ...(attrs.note ? { note: short(mask(clean(attrs.note)), 120) } : {}) })
  }
  // The id node() would give this label, without making a node.
  const idOf = (type, label) => `${type}:${slug(short(mask(clean(label)), 140))}`
  return { node, edge, nodes, edges, idOf }
}

// Pure: inputs are already-redacted, already-parsed record structures.
function buildGraph(input, { subjectKey = name => slug(name), mask = text => text } = {}) {
  const g = createGraph(mask)
  const stakeholders = input.stakeholders || []
  const byKey = new Map()
  for (const p of stakeholders) {
    const name = personPart(p.name) || clean(p.name)
    if (!name) continue
    const id = g.node('person', name, { key: slug(name), files: ['stakeholders.md'], role: clean(p.role) || undefined, signal: p.signal || undefined, inStakeholders: true })
    byKey.set(subjectKey(name), id)
    byKey.set(slug(name), id)
  }
  // A role resolves to a person only when exactly one stakeholder holds it.
  const roleMatches = new Map()
  for (const p of stakeholders) {
    const role = clean(p.role).toLowerCase()
    if (role) roleMatches.set(role, roleMatches.has(role) ? null : byKey.get(slug(personPart(p.name) || p.name)))
  }

  // Resolve a cell to a person or role node. Exact full-name match first, then
  // the same first-name subject key the trust signals use - and only when that
  // key is unique among stakeholders. No match: a new, flagged node.
  const keyCount = new Map()
  for (const p of stakeholders) {
    const k = subjectKey(personPart(p.name) || p.name)
    keyCount.set(k, (keyCount.get(k) || 0) + 1)
  }
  // Surname-only references ("Mroz") resolve when exactly one stakeholder
  // carries that surname.
  const surnames = new Map()
  for (const p of stakeholders) {
    const parts = (personPart(p.name) || '').split(/\s+/)
    if (parts.length < 2) continue
    const last = parts[parts.length - 1].toLowerCase()
    surnames.set(last, surnames.has(last) ? null : byKey.get(slug(personPart(p.name))))
  }
  function tagRole(id, usage) {
    const n = g.nodes.get(id)
    n.roles = [...new Set([...(n.roles || []), usage])].sort()
    return id
  }
  function match(name) {
    const exact = byKey.get(slug(name))
    if (exact) return exact
    const words = name.split(/\s+/)
    const key = subjectKey(name)
    // A first name alone ("Lena") resolves when one stakeholder has it. A
    // different full name ("Lena Ortiz-Brandt") is a different person.
    if (words.length === 1 && looksLikePerson(name) && keyCount.get(key) === 1 && byKey.get(key)) return byKey.get(key)
    if (words.length === 1 && surnames.get(name.toLowerCase())) return surnames.get(name.toLowerCase())
    return roleMatches.get(name.toLowerCase()) || ''
  }
  function one(raw, file, usage) {
    const name = personPart(raw)
    // "nobody until Monday", "no one on weekends": a statement that no party
    // holds the role, not a role called "nobody until Monday".
    if (!name || NOT_A_PARTY.test(name) || /^(?:nobody|no one|none|unknown|tbd|unassigned)\b/i.test(name)) return ''
    const found = match(name)
    if (found) return tagRole(found, usage)
    // "Sam funds it": try the leading capitalised name, for matching only.
    const lead = (name.match(/^\p{Lu}[\p{L}'’.-]*(?:\s+\p{Lu}[\p{L}'’.-]*){0,2}/u) || [])[0]
    if (lead && lead !== name && !/['\u2019]s$/i.test(lead)) {
      const viaLead = match(lead)
      if (viaLead) return tagRole(viaLead, usage)
    }
    // The terms table names a team or system, never a new person. It may
    // name someone the record already holds as a person.
    // Return it as is: "uses term" is not a role the person holds.
    if (usage === 'uses term' && g.nodes.get(g.idOf('person', name))) return g.idOf('person', name)
    // The operating map's "who notices" column names a role ("Clerk", "Gate
    // clerk"): it resolves to a person only when stakeholders.md holds one.
    if (usage !== 'uses term' && usage !== 'notices' && looksLikePerson(name)) return g.node('person', name, { files: [file], inStakeholders: false, roles: [usage] })
    return g.node('role', name, { files: [file], roles: [usage] })
  }
  // A cell may name several parties: "FDE + Denise", "Sam / compliance".
  function parties(cell) {
    // A source tag says where the name came from; it is not part of the name.
    const raw = present(String(cell == null ? '' : cell).replace(/\[source:[^\]]*\]/gi, ' '))
    return raw ? raw.split(/\s+(?:\+|&|\/|and)\s+/i).map(present).filter(Boolean) : []
  }
  function party(cell, file, usage) {
    return parties(cell).map(p => one(p, file, usage)).filter(Boolean)
  }
  // Every [source: ...] tag on the line is a source; a second one is not dropped.
  function sourcesOf(text) {
    if (input.sourceReferences) return input.sourceReferences(text)
    const ref = input.sourceReference ? input.sourceReference(text) : ''
    return ref ? [ref] : []
  }
  function evidence(text, file) {
    const refs = sourcesOf(text)
    if (refs.length) return refs.map(ref => g.node('evidence', ref, { files: [file], kind: 'source' }))
    const value = present(text)
    // node() masks before it cuts; clipping here first could split a term.
    return value ? g.node('evidence', value, { files: [file], kind: 'note' }) : ''
  }

  // Outcome and its signer (success.md).
  const success = input.success || {}
  let outcome = ''
  if (present(success.doneWhen)) outcome = g.node('outcome', success.doneWhen, { key: 'done-when', files: ['success.md'] })
  if (present(success.signer)) {
    const signer = party(success.signer, 'success.md', 'signs off')
    if (outcome) g.edge(outcome, 'signed off by', signer, { file: 'success.md' })
    void signer
  }

  // Decisions: approval stamps and long-form Owner lines only.
  for (const d of input.decisions || []) {
    const body = clean(String(d.text || '').split('\n')[0]
      .replace(/^[-*+]\s*\[(?:\d{4}-\d{2}-\d{2}|undated)\]\s*/, '')
      .replace(/^#{2,3}\s+\[?\d{4}-\d{2}-\d{2}\]?\s*(?:-\s*)?/, '')
      .replace(/\[@[^\]]+\]\s*/g, '')
      .replace(/\s*\[(?:approved|source):[^\]]*\]/gi, ''))
    if (!body) continue
    const id = g.node('decision', body, { key: `${d.date || 'undated'}-${slug(body)}`.slice(0, 72), files: ['decisions.md'], date: d.date })
    const src = input.sourceReference ? input.sourceReference(d.text) : ''
    // Without a source the decision is a claim, and so is its approval.
    const stamp = (String(d.text).match(/\[approved:\s*([^\]]+)\]/i) || [])[1]
    if (stamp) g.edge(id, 'approved by', party(stamp, 'decisions.md', 'approves'), { file: 'decisions.md', status: src ? 'recorded' : 'unconfirmed' })
    const owner = (String(d.text).match(/^\s*[-*]\s*Owner:\s*(.+)$/im) || [])[1]
    if (owner) g.edge(id, 'decided by', party(owner, 'decisions.md', 'decides'), { file: 'decisions.md', status: stamp && src ? 'recorded' : 'unconfirmed' })
    if (src) g.edge(id, 'source', sourcesOf(d.text).map(ref => g.node('evidence', ref, { files: ['decisions.md'], kind: 'source' })), { file: 'decisions.md' })
    else g.nodes.get(id).status = 'claim'
  }

  // Decision rights (stakeholders.md): who decides each named decision. A
  // blank, unknown or TBD decider is a gap, not a person.
  for (const r of input.decisionRights || []) {
    const label = present(r.decision)
    if (!label) continue
    const status = present(r.status)
    const id = g.node('decision', label, { key: `rights-${slug(label)}`, files: ['stakeholders.md'], status: status || undefined })
    const raw = clean(r.decider).replace(/[*_`]/g, '')
    const who = present(raw) && !/^(?:unknown|tbd|pending|not stated|unassigned|nobody|no one|none|\?)/i.test(raw)
      ? party(raw, 'stakeholders.md', 'decides') : []
    if (who.length) g.edge(id, 'decided by', who, { file: 'stakeholders.md', status: UNCONFIRMED.test(status) ? 'unconfirmed' : 'recorded' })
    else g.nodes.get(id).deciderMissing = true
  }

  // Value ledger: promised -> measured -> accepted by -> evidence.
  // The ledger is append-only: a later row for the same slice is the current
  // state of that deliverable. Earlier rows stay in delivery.md as history.
  const latest = new Map()
  for (const r of input.valueRows || []) {
    const label = present(r.slice) || present(r.promised)
    if (label) { latest.delete(slug(label)); latest.set(slug(label), r) }
  }
  for (const r of latest.values()) {
    const label = present(r.slice) || present(r.promised)
    if (!label) continue
    const id = g.node('deliverable', label, { files: ['delivery.md'], status: r.state, promised: present(r.promised) || undefined, measured: present(r.measured) || undefined })
    if (outcome) g.edge(id, 'serves', outcome, { file: 'delivery.md', status: 'unconfirmed' })
    const accepter = input.acceptanceName ? input.acceptanceName(r.accepted) : present(r.accepted)
    if (accepter) g.edge(id, 'accepted by', party(accepter, 'delivery.md', 'accepts'), { file: 'delivery.md', status: r.state === 'accepted' ? 'recorded' : 'unconfirmed' })
    if (present(r.evidence)) g.edge(id, 'evidence', evidence(r.evidence, 'delivery.md'), { file: 'delivery.md', status: r.evidenceMissing ? 'unconfirmed' : 'recorded' })
  }

  // Risks: open ones only, with an owner when the table names one.
  const owners = new Map((input.riskOwners || []).map(r => [clean(r.risk).toLowerCase(), r.owner]))
  for (const r of input.risks || []) {
    const id = g.node('risk', r.text, { files: ['risks.md'], severity: r.severity })
    const owner = owners.get(clean(r.text).toLowerCase())
    if (owner) g.edge(id, 'owned by', party(owner, 'risks.md', 'owns risk'), { file: 'risks.md' })
  }

  // Assumptions: claims under test, never evidence by themselves.
  for (const a of input.assumptions || []) {
    const label = present(a.assumption)
    if (!label) continue
    const status = present(a.status).toUpperCase() || 'OPEN'
    const id = g.node('assumption', label, { files: ['assumptions.md'], status, blast: present(a.blast) || undefined })
    if (present(a.evidence)) g.edge(id, 'evidence', evidence(a.evidence, 'assumptions.md'), { file: 'assumptions.md', status: status === 'CONFIRMED' ? 'recorded' : 'unconfirmed' })
  }

  // Operating map: exception -> who notices -> system of record then.
  for (const x of input.exceptions || []) {
    const label = present(x.exception)
    if (!label || /^unknown/i.test(label)) continue
    const id = g.node('exception', label, { files: ['terrain.md'] })
    if (present(x.notices)) g.edge(id, 'noticed by', party(x.notices, 'terrain.md', 'notices'), { file: 'terrain.md' })
    if (present(x.system)) g.edge(id, 'system of record', g.node('system', x.system, { files: ['terrain.md'] }), { file: 'terrain.md' })
    if (present(x.evidence)) g.edge(id, 'evidence', evidence(x.evidence, 'terrain.md'), { file: 'terrain.md' })
  }

  // Domain map: the customer's terms, the system that owns each record, who
  // may change it, and conflicts. Status "reading"/"conflict" stays dashed.
  const systemsByEntity = new Map()
  const unsourcedRows = []
  for (const e of input.entities || []) {
    const label = present(e.entity)
    if (!label) continue
    const unconfirmed = UNCONFIRMED.test(present(e.status))
    const id = g.node('entity', label, { files: ['terrain.md'], meaning: present(e.meaning) || undefined, identifier: present(e.identifier) || undefined, status: present(e.status) || undefined })
    const sys = present(e.system)
    if (sys) {
      for (const one of sys.split(/\s*(?:\/|;|\band\b|,)\s*/).map(present).filter(Boolean)) {
        const sid = g.node('system', one, { files: ['terrain.md'] })
        g.edge(id, 'system of record', sid, { file: 'terrain.md', status: unconfirmed ? 'unconfirmed' : 'recorded' })
        const set = systemsByEntity.get(id) || new Set()
        set.add(sid); systemsByEntity.set(id, set)
      }
    }
    if (present(e.changedBy)) g.edge(id, 'changed by', party(e.changedBy, 'terrain.md', 'changes records'), { file: 'terrain.md', status: unconfirmed ? 'unconfirmed' : 'recorded' })
    for (const rel of present(e.related).split(/\s*(?:,|;)\s*/).map(present).filter(Boolean)) {
      g.edge(id, 'related to', g.node('entity', rel, { files: ['terrain.md'] }), { file: 'terrain.md', status: 'unconfirmed' })
    }
    if (present(e.evidence)) g.edge(id, 'evidence', evidence(e.evidence, 'terrain.md'), { file: 'terrain.md', status: unconfirmed ? 'unconfirmed' : 'recorded' })
    else { g.nodes.get(id).evidenceMissing = true; unsourcedRows.push({ id, label }) }
  }
  const termRows = []
  for (const t of input.terms || []) {
    const term = present(t.term)
    if (!term) continue
    const entity = g.nodes.get(`entity:${slug(term)}`) ? `entity:${slug(term)}` : g.node('term', term, { files: ['terrain.md'] })
    termRows.push({ t, term, entity })
  }
  let index = null
  const wordsOnly = text => String(text).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const termIndex = () => index || (index = [...g.nodes.values()].filter(n => n.type === 'entity' || n.type === 'term').map(n => [` ${wordsOnly(n.label)} `, n.id]).filter(([k]) => k.trim()))
  for (const c of input.conflicts || []) {
    const label = present(c.conflict)
    if (!label) continue
    const open = !/^(?:settled|closed|resolved)\b/i.test(present(c.status))
    const id = g.node('conflict', label, { files: ['terrain.md'], status: open ? 'open' : 'settled', sources: present(c.sources) || undefined, nextCheck: present(c.next) || undefined })
    if (present(c.decider)) g.edge(id, 'decided by', party(c.decider, 'terrain.md', 'decides conflict'), { file: 'terrain.md' })
    // A conflict row names the entity it is about when the entity label
    // appears in it as a whole word. Exact match only - no fuzzy linking.
    const padded = ` ${wordsOnly(label)} `
    for (const [needle, target] of termIndex()) {
      if (padded.includes(needle)) g.edge(id, 'about', target, { file: 'terrain.md' })
    }
  }
  // Term links come after conflicts, so a name that decides a conflict is
  // already a person when the terms table names it in Where.
  for (const { t, term, entity } of termRows) {
    const where = present(t.where)
    if (where) {
      const target = party(where, 'terrain.md', 'uses term')
      if (!target.length) continue
      g.edge(entity, 'means', target, { file: 'terrain.md', note: present(t.meaning) || '', status: present(t.evidence) ? 'recorded' : 'unconfirmed' })
    }
    if (!present(t.evidence)) unsourcedRows.push({ id: entity, label: where ? `${term} (${where})` : term })
  }

  // Internal keys are slugs of record text. Published ids are opaque
  // (type plus position) so no id can carry a name, email or custom term.
  const ordered = [...g.nodes.values()].sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || a.id.localeCompare(b.id))
  const seq = {}
  const rename = new Map(ordered.map(n => { seq[n.type] = (seq[n.type] || 0) + 1; return [n.id, `${n.type}-${seq[n.type]}`] }))
  const nodes = ordered.map(n => ({ ...n, id: rename.get(n.id) }))
  const edges = [...g.edges.values()].map(e => ({ ...e, from: rename.get(e.from), to: rename.get(e.to) }))
    .sort((a, b) => a.from.localeCompare(b.from, 'en', { numeric: true }) || a.rel.localeCompare(b.rel) || a.to.localeCompare(b.to, 'en', { numeric: true }))
  const graph = {
    nodes, edges,
    unsourcedRows: unsourcedRows.map(r => ({ id: rename.get(r.id), label: short(mask(clean(r.label)), 80) })),
    multiSystem: [...systemsByEntity].filter(([, s]) => s.size > 1).map(([id, s]) => ({ id: rename.get(id), systems: [...s].map(x => rename.get(x)).sort() })),
    truncated: input.truncated || [],
    coverage: coverageOf(input),
  }
  graph.gaps = graphGaps(graph)
  return graph
}

// Findings that only the joined graph can show. Existing doctor checks
// (unsourced decisions, claimed value, missing signer, duplicate people) stay
// where they are; these do not repeat them.
function graphGaps(graph) {
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  const gaps = []
  // Only once the team is mapped: before stakeholders.md has any row, every
  // name is missing and the existing signer check already covers it.
  const mapped = graph.nodes.some(n => n.inStakeholders === true)
  const outsiders = mapped ? graph.nodes.filter(n => n.type === 'person' && n.inStakeholders === false) : []
  if (outsiders.length) {
    gaps.push({
      kind: 'unknown-person',
      file: 'stakeholders.md',
      ids: outsiders.map(n => n.id),
      title: outsiders.length === 1 ? `${outsiders[0].label} is not in stakeholders.md` : `${outsiders.length} named people are not in stakeholders.md`,
      fix: 'Add them to stakeholders.md, or correct the name where it is used.',
      text: `${outsiders.length} person(s) named as ${[...new Set(outsiders.flatMap(n => n.roles || []))].join(', ') || 'a party'} are not in stakeholders.md (e.g. "${outsiders[0].label}") - add them or correct the name`,
    })
  }
  const discussed = new Set(graph.edges.filter(e => e.rel === 'about').map(e => e.to))
  for (const m of graph.multiSystem) {
    if (!discussed.has(m.id)) {
      gaps.push({
        kind: 'two-systems',
        file: 'terrain.md',
        ids: [m.id, ...m.systems],
        title: `${byId.get(m.id).label} has ${m.systems.length} systems of record`,
        fix: 'Add a conflict row in terrain.md that says which system wins and who decides.',
        text: `"${byId.get(m.id).label}" has ${m.systems.length} systems of record (${m.systems.map(s => byId.get(s).label).join(', ')}) and no conflict row - record which one wins and who decides in terrain.md ## Domain map`,
      })
    }
  }
  const decided = new Set(graph.edges.filter(e => e.rel === 'decided by').map(e => e.from))
  const undecided = graph.nodes.filter(n => n.type === 'conflict' && n.status === 'open' && !decided.has(n.id))
  if (undecided.length) {
    gaps.push({
      kind: 'conflict-no-decider',
      file: 'terrain.md',
      ids: undecided.map(n => n.id),
      title: undecided.length === 1 ? `Nobody decides "${undecided[0].label}"` : `${undecided.length} open conflicts have nobody who decides`,
      fix: 'Fill Who decides in the conflicts table in terrain.md.',
      text: `${undecided.length} open conflict(s) name nobody who decides (e.g. "${undecided[0].label}") - fill Who decides in terrain.md`,
    })
  }
  const noDecider = graph.nodes.filter(n => n.type === 'decision' && n.deciderMissing)
  if (noDecider.length) {
    gaps.push({
      kind: 'decision-no-decider',
      file: 'stakeholders.md',
      ids: noDecider.map(n => n.id),
      title: noDecider.length === 1 ? `Nobody decides "${noDecider[0].label}"` : `${noDecider.length} decision rights have nobody who decides`,
      fix: 'Name the person who decides in the decision-rights table in stakeholders.md.',
      text: `${noDecider.length} decision right(s) name nobody who decides (e.g. "${noDecider[0].label}") - name the person in the decision-rights table in stakeholders.md`,
    })
  }
  const unsourced = graph.unsourcedRows || []
  if (unsourced.length) {
    gaps.push({
      kind: 'domain-no-evidence',
      file: 'terrain.md',
      ids: [...new Set(unsourced.map(r => r.id))],
      title: unsourced.length === 1 ? `${unsourced[0].label} cites no evidence` : `${unsourced.length} domain map rows cite no evidence`,
      fix: 'Add who said it, or where it was seen, in terrain.md.',
      text: `${unsourced.length} domain map row(s) cite no evidence (e.g. "${unsourced[0].label}") - add who said it or where it was seen`,
    })
  }
  return gaps
}

// Coverage of the structured rows the graph read. Item ids belong to one
// snapshot: an id such as assumption-2 can name a different row after the
// record changes, so never treat a reused id as proof of identity.
function coverageOf(input) {
  const cappedTables = input.cappedTables || []
  return { version: 1, scope: 'structuredRows', rowLimit: MAX_ROWS, cappedTables, complete: cappedTables.length === 0 }
}

function coverageNote(coverage) {
  if (!coverage || coverage.complete) return ''
  return `Incomplete: only the first ${coverage.rowLimit} rows of ${coverage.cappedTables.join(', ')} were read; later rows were skipped.`
}

function summary(graph) {
  const count = {}
  for (const n of graph.nodes) count[n.type] = (count[n.type] || 0) + 1
  const unconfirmed = graph.edges.filter(e => e.status === 'unconfirmed').length
  return {
    nodes: graph.nodes.length,
    edges: graph.edges.length,
    unconfirmed,
    byType: Object.fromEntries(TYPES.filter(t => count[t]).map(t => [t, count[t]])),
  }
}

const EMPTY_NOTE = 'The record has no structured rows to connect yet. Fill stakeholders, decisions, the value ledger and the terrain domain map.'
function toText(graph, title = '') {
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  const s = summary(graph)
  const out = [`ENGAGEMENT GRAPH${title ? ' - ' + title : ''}`]
  out.push(`${s.nodes} node(s): ${Object.entries(s.byType).map(([t, n]) => `${n} ${t}`).join(' · ') || 'none'} | ${s.edges} link(s), ${s.unconfirmed} unconfirmed`)
  if (!s.nodes) {
    out.push('', EMPTY_NOTE)
  }
  for (const type of TYPES) {
    const list = graph.nodes.filter(n => n.type === type)
    if (!list.length) continue
    out.push('', type.toUpperCase())
    for (const n of list) {
      const flags = [n.status, n.inStakeholders === false ? 'not in stakeholders.md' : '', n.evidenceMissing ? 'no evidence' : '', n.deciderMissing ? 'nobody decides' : ''].filter(Boolean)
      out.push(`  ${n.label}${flags.length ? `  [${flags.join('; ')}]` : ''}`)
      for (const e of graph.edges.filter(x => x.from === n.id)) {
        const to = byId.get(e.to)
        out.push(`    ${e.status === 'unconfirmed' ? '-.' : '->'} ${e.rel}: ${to ? to.label : e.to}${e.note ? ` (${e.note})` : ''}`)
      }
    }
  }
  if (graph.coverage && !graph.coverage.complete) out.splice(2, 0, '', `WARNING: ${coverageNote(graph.coverage)} Archive resolved rows (keep one table per file), or read the source file.`)
  if ((graph.truncated || []).length) out.push('', `Not read: rows beyond ${graph.truncated.join(', ')}. Archive resolved rows; the graph reads only the first table in each file.`)
  if (graph.gaps.length) {
    out.push('', `GAPS (${graph.gaps.length})`)
    graph.gaps.forEach((g, i) => out.push(`  ${i + 1}. ${g.text}`))
  }
  out.push('', 'Derived from .fde/ files; read-only. The record is the source of truth; -. marks an unconfirmed link.')
  return out.join('\n')
}

// Mermaid labels come from customer records: escape everything Mermaid or a
// Markdown renderer could read as syntax or markup.
function mermaidLabel(text) {
  return short(text, 60)
    .replace(/#/g, '#35;').replace(/&/g, '#amp;').replace(/"/g, '#quot;').replace(/</g, '#lt;').replace(/>/g, '#gt;')
    .replace(/[[\]{}()|`]/g, ' ').replace(/[\r\n]+/g, ' ').trim() || '?'
}
function toMermaid(graph) {
  const ids = new Map(graph.nodes.map((n, i) => [n.id, `n${i}`]))
  const shape = { person: ['([', '])'], role: ['([', '])'], decision: ['[', ']'], deliverable: ['[[', ']]'], outcome: ['{{', '}}'], risk: ['>', ']'], conflict: ['{', '}'], system: ['[(', ')]'], evidence: ['[/', '/]'] }
  const lines = ['flowchart LR']
  for (const n of graph.nodes) {
    const [open, close] = shape[n.type] || ['[', ']']
    lines.push(`  ${ids.get(n.id)}${open}"${mermaidLabel(`${n.type}: ${n.label}`)}"${close}`)
  }
  for (const e of graph.edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) continue
    lines.push(`  ${ids.get(e.from)} ${e.status === 'unconfirmed' ? '-.' : '--'} "${mermaidLabel(e.rel)}" ${e.status === 'unconfirmed' ? '.->' : '-->'} ${ids.get(e.to)}`)
  }
  return lines.join('\n')
}

// Read helpers for agents. Matching is lexical and exact on words; a miss is
// reported as "not in the record", never filled with a guess.
const STOP = new Set('the a an and or of to for in on at by with is are was were be been it its this that what which who whom whose how why when where does do did has have had can could should would will our their your about from into than then there these those any all'.split(' '))
function words(text) {
  return [...new Set(String(text || '').toLowerCase().normalize('NFKD').split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3 && !STOP.has(w)))]
}
function search(graph, query, { limit = 20 } = {}) {
  const terms = words(query)
  if (!terms.length) return []
  const scored = []
  for (const n of graph.nodes) {
    const hay = words([n.label, n.type, n.role, n.meaning, n.identifier].filter(Boolean).join(' '))
    const hits = terms.filter(t => hay.some(h => h === t || (t.length >= 5 && h.startsWith(t))))
    if (hits.length) scored.push({ node: n, score: hits.length / terms.length })
  }
  return scored.sort((a, b) => b.score - a.score || a.node.id.localeCompare(b.node.id)).slice(0, limit)
}
function neighbors(graph, id, hops = 1) {
  const depth = Math.max(1, Math.min(2, Number(hops) || 1))
  const seen = new Set([id])
  let frontier = new Set([id])
  const links = new Set()
  for (let d = 0; d < depth; d++) {
    const next = new Set()
    for (const e of graph.edges) {
      for (const [a, b] of [[e.from, e.to], [e.to, e.from]]) {
        if (!frontier.has(a)) continue
        links.add(e)
        if (!seen.has(b)) { seen.add(b); next.add(b) }
      }
    }
    frontier = next
  }
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  return { nodes: [...seen].map(x => byId.get(x)).filter(Boolean), edges: [...links] }
}

const MAX_ROWS = 500
module.exports = { EMPTY_NOTE, MAX_ROWS, TYPES, buildGraph, coverageOf, coverageNote, graphGaps, summary, toText, toMermaid, mermaidLabel, search, neighbors, words, looksLikePerson, personPart }
