'use strict'

// Open risks that stay open for weeks. A risk that `fde log risk` dated two or
// more weeks ago and that nobody retired is an escalation candidate: take it to
// its owner (or the sponsor), or retire it with a reason. Read-only and local.
//
// Age comes only from a date the CLI wrote: a dated line ("- [YYYY-MM-DD]
// [@who] text"), or, for a table row, the dated line that `fde tidy` moved to
// ## Retired as a duplicate of that row. Any other table row has an unknown age
// and never shows here; inventing an age would be worse than leaving it out.

const AGING_DAYS = 14
const DATED_RISK_RE = /^-\s*\[(\d{4}-\d{2}-\d{2})\]\s*(?:\[@([^\]]+)\]\s*)?(.*)$/

function daysBetween(from, to) {
  const a = Date.parse(from + 'T00:00:00Z')
  const b = Date.parse(to + 'T00:00:00Z')
  if (Number.isNaN(a) || Number.isNaN(b)) return null
  return Math.floor((b - a) / 86400000)
}

// The "[@handle]" on a CLI line is who logged the risk, not who owns it. The
// owner comes only from the register table's Owner column, when one row's Risk
// cell matches the text exactly (case and spacing ignored).
function tableOwners(body) {
  const owners = new Map()
  const lines = body.split('\n').filter(l => /^\s*\|/.test(l))
  if (lines.length < 2) return owners
  const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())
  const head = cells(lines[0]).map(h => h.toLowerCase())
  const ri = head.indexOf('risk'), oi = head.indexOf('owner')
  if (ri === -1 || oi === -1) return owners
  for (const l of lines.slice(1)) {
    const cs = cells(l)
    if (!cs[ri] || /^:?-+:?$/.test(cs[ri])) continue
    const key = norm(cs[ri])
    owners.set(key, owners.has(key) ? '' : (cs[oi] || ''))
  }
  return owners
}
const norm = t => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim()

// First words of a risk: `fde tidy` treats two open risks with the same
// fingerprint as one risk.
function riskFingerprint(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\[(?:\d{4}-\d{2}-\d{2}|undated)\]/g, '')
    .replace(/\[@[^\]]+\]/g, '')
    .replace(/^\s*[-*|]\s*/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 5)
    .join(' ')
}

// The whole risk text without tags, case and end punctuation. Punctuation inside
// stays: "0.5 seconds" and "0-5 seconds" are different risks. Age moves between two
// lines only when they say the same thing; the first words alone can match a
// different risk and give it a false date.
const riskKey = text => String(text || '').toLowerCase()
  .replace(/\[(?:\d{4}-\d{2}-\d{2}|undated|@[^\]]+|(?:reason|owner|source|signal)\s*:[^\]]*)\]/g, ' ')
  .replace(/^[\s|*-]+|[\s|.;,]+$/g, '').replace(/\s+/g, ' ')

// Dates of the lines tidy moved out as duplicates, by risk text. A risk that
// was really retired after that starts again when somebody logs it anew. A
// retired table row keeps its other cells, so each cell is compared.
function tidiedDates(retired) {
  const echoes = [], ended = new Map(), dates = new Map()
  for (const raw of retired.split('\n')) {
    const m = raw.trim().match(/^-\s*\[(\d{4}-\d{2}-\d{2})\]\s*\((tidy dedupe|retired)\)\s*(?:\[(\d{4}-\d{2}-\d{2})\]\s*)?(.*)$/)
    if (!m) continue
    if (m[2] === 'retired') {
      for (const key of [m[4], ...m[4].split('|')].map(riskKey)) if (key && m[1] > (ended.get(key) || '')) ended.set(key, m[1])
    } else if (m[3] && riskKey(m[4])) echoes.push({ key: riskKey(m[4]), moved: m[1], date: m[3] })
  }
  for (const e of echoes) {
    if (ended.has(e.key) && ended.get(e.key) >= e.moved) continue
    if (!dates.has(e.key) || e.date < dates.get(e.key)) dates.set(e.key, e.date)
  }
  return dates
}

const CLOSED_STATUS = /^(?:closed|resolved|retired|accepted)$/i
function openTableRisks(body) {
  const lines = body.split('\n').filter(l => /^\s*\|/.test(l))
  if (lines.length < 2) return []
  const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())
  const head = cells(lines[0]).map(h => h.toLowerCase())
  const ri = head.indexOf('risk'), si = head.indexOf('status')
  if (ri === -1) return []
  return lines.slice(1).map(cells)
    .filter(cs => cs[ri] && !/^:?-+:?$/.test(cs[ri]) && !(si !== -1 && CLOSED_STATUS.test(cs[si] || '')))
    .map(cs => cs[ri])
}

// A sealed risk reads as a placeholder here. It has nothing to act on, and
// naming it would hide the oldest risk the FDE can act on.
const SEALED = /^\(private - redacted\)$/

function agingRisks(risksMd, opts = {}) {
  const today = opts.today || new Date().toISOString().slice(0, 10)
  const minDays = opts.days == null ? AGING_DAYS : opts.days
  const [body, ...rest] = String(risksMd || '').split(/^#{1,6}\s+Retired\b/im)
  const owners = tableOwners(body)
  const tidied = tidiedDates(rest.join('\n'))
  // Earliest date per text: a backfilled entry can sit after a newer echo.
  const byText = new Map()
  const add = (text, date, loggedBy) => {
    if (!text || SEALED.test(text)) return
    const key = norm(text)
    const echo = tidied.get(riskKey(text))
    if (echo && (!date || echo < date)) date = echo
    if (!date) return
    const prev = byText.get(key)
    if (!prev || date < prev.date) byText.set(key, { date, loggedBy, text })
  }
  for (const raw of body.split('\n')) {
    const m = raw.trim().match(DATED_RISK_RE)
    if (!m) continue
    const text = m[3].trim()
    if (/^\[[xX]\]\s/.test(text) || /^(?:closed|resolved|retired|accepted)\s*:/i.test(text)) continue
    add(text, m[1], (m[2] || '').trim())
  }
  for (const text of openTableRisks(body)) add(text, '', '')
  const out = []
  for (const [key, r] of byText) {
    const age = daysBetween(r.date, today)
    if (age == null || age < minDays) continue
    out.push({ ...r, owner: owners.get(key) || '', ageDays: age })
  }
  return out.sort((x, y) => y.ageDays - x.ageDays)
}

// Owner and opening date for each risk text, where the record holds them.
function riskFacts(risksMd, today) {
  const owners = tableOwners(String(risksMd || '').split(/^#{1,6}\s+Retired\b/im)[0])
  const dates = new Map(agingRisks(risksMd, { days: 0, today }).map(r => [norm(r.text), r.date]))
  return text => ({ owner: owners.get(norm(text)) || '', since: dates.get(norm(text)) || '' })
}

module.exports = { agingRisks, riskFacts, riskFingerprint, daysBetween, AGING_DAYS }
