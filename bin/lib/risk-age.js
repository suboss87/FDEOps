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

function agingRisks(risksMd, opts = {}) {
  const today = opts.today || new Date().toISOString().slice(0, 10)
  const minDays = opts.days == null ? AGING_DAYS : opts.days
  const body = String(risksMd || '').split(/^#{1,6}\s+Retired\b/im)[0]
  const out = []
  const seen = new Set()
  for (const raw of body.split('\n')) {
    const m = raw.trim().match(DATED_RISK_RE)
    if (!m) continue
    const text = m[3].trim()
    if (!text || /^\[[xX]\]\s/.test(text) || /^(?:closed|resolved|retired|accepted)\s*:/i.test(text)) continue
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const age = daysBetween(m[1], today)
    if (age == null || age < minDays) continue
    out.push({ date: m[1], owner: (m[2] || '').trim(), text, ageDays: age })
  }
  return out.sort((x, y) => y.ageDays - x.ageDays)
}

module.exports = { agingRisks, daysBetween, AGING_DAYS }
