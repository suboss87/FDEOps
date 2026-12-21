'use strict'

// Checks the headline of the newest sponsor update and exec narrative in
// delivery.md (or a draft file). Local text only: no network, no model.
// A headline is the line a reader takes away, so every number in it needs
// a source the reader can inspect, or an estimate with its basis.
const { hasSource } = require('./provenance')

const MAX_WORDS = 25
const BLOCK_RE = /^##\s+(Status|Exec narrative)\s+-\s+(\d{4}-\d{2}-\d{2})/i
const HEADLINE_RE = /^\s*(?:[-*]\s*)?\*\*(Headline|Governing thought):\*\*\s*(.*)$/i
const ESTIMATE_RE = /[([]\s*estimate\s*:\s*[^)\]\s][^)\]]*[)\]]/i

// The newest block of each kind; older updates are history, not the draft.
function newestBlocks(doc) {
  const lines = String(doc || '').split('\n')
  const newest = {}
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(BLOCK_RE)
    if (!m) continue
    const kind = m[1].toLowerCase()
    let end = i + 1
    while (end < lines.length && !/^##\s/.test(lines[end])) end++
    if (!newest[kind] || m[2] >= newest[kind].date) newest[kind] = { kind, date: m[2], title: lines[i].replace(/^##\s+/, '').trim(), start: i, end }
  }
  return Object.values(newest).sort((a, b) => a.start - b.start).map(b => ({ ...b, lines: lines.slice(b.start, b.end) }))
}

// Text a reader sees as the claim: citations, grades and markup removed.
function claimText(text) {
  return text
    .replace(/\[(?:source|grade|estimate)\s*:[^\]]*\]/gi, ' ')
    .replace(/\(([^()]*)\)/g, (all, inner) => (hasSource(`(${inner})`) || /^\s*estimate\b/i.test(inner) || /^\s*[ABCE]\s*(?:,|$)/.test(inner) ? ' ' : all))
    .replace(/[*`_]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// Numbers that make a claim. Dates, years, quarters and week labels set the
// time frame; they are not measurements.
function claimNumbers(text) {
  const t = text
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b(?:week|wk|day|sprint|phase|step|option)\s*\d+\b/gi, ' ')
    .replace(/\b[WQ]\d{1,2}\b/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/^\s*\d+[.)]\s+/, ' ')
  return [...new Set(t.match(/\d[\d,.]*%?/g) || [])].map(n => n.replace(/[.,]+$/, ''))
}

function lintHeadline(raw) {
  const issues = []
  const claim = claimText(raw)
  const words = claim ? claim.split(' ').filter(w => /\w/.test(w)).length : 0
  if (!words) issues.push('headline is empty')
  if (words > MAX_WORDS) issues.push(`${words} words (max ${MAX_WORDS}); keep the meaning, move detail to the body`)
  const sourced = hasSource(raw) || ESTIMATE_RE.test(raw)
  if (!sourced) for (const n of claimNumbers(claim)) issues.push(`number "${n}" has no source; add [source: ...], a record file, or (estimate: basis)`)
  return { words, issues }
}

function lintHeadlines(doc) {
  const headlines = []
  for (const block of newestBlocks(doc)) {
    block.lines.forEach((line, i) => {
      const m = line.match(HEADLINE_RE)
      if (!m) return
      const { words, issues } = lintHeadline(m[2])
      headlines.push({ section: block.title, label: m[1], line: block.start + i + 1, text: m[2].trim(), words, issues })
    })
  }
  return { headlines, fails: headlines.reduce((n, h) => n + h.issues.length, 0) }
}

module.exports = { lintHeadlines, lintHeadline, claimNumbers, MAX_WORDS }
