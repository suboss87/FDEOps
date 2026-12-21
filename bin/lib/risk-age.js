'use strict'

// Open risks that stay open for weeks. A risk that `fde log risk` dated two or
// more weeks ago and that nobody retired is an escalation candidate: take it to
// its owner (or the sponsor), or retire it with a reason. Read-only and local.
//
// Only dated lines count ("- [YYYY-MM-DD] [@owner] text", the shape the CLI
// writes). Table rows carry no date, so their age is unknown and they never
// show here; inventing an age would be worse than leaving it out.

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

function agingRisks(risksMd, opts = {}) {
  const today = opts.today || new Date().toISOString().slice(0, 10)
  const minDays = opts.days == null ? AGING_DAYS : opts.days
  const body = String(risksMd || '').split(/^#{1,6}\s+Retired\b/im)[0]
  const owners = tableOwners(body)
  // Earliest date per text: a backfilled entry can sit after a newer echo.
  const byText = new Map()
  for (const raw of body.split('\n')) {
    const m = raw.trim().match(DATED_RISK_RE)
    if (!m) continue
    const text = m[3].trim()
    if (!text || /^\[[xX]\]\s/.test(text) || /^(?:closed|resolved|retired|accepted)\s*:/i.test(text)) continue
    const key = norm(text)
    const prev = byText.get(key)
    if (!prev || m[1] < prev.date) byText.set(key, { date: m[1], loggedBy: (m[2] || '').trim(), text })
  }
  const out = []
  for (const [key, r] of byText) {
    const age = daysBetween(r.date, today)
    if (age == null || age < minDays) continue
    out.push({ ...r, owner: owners.get(key) || '', ageDays: age })
  }
  return out.sort((x, y) => y.ageDays - x.ageDays)
}

module.exports = { agingRisks, daysBetween, AGING_DAYS }
