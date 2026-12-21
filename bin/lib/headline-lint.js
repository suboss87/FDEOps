'use strict'

// Checks the headline of the newest sponsor update and exec narrative in
// delivery.md (or a draft file). Local text only: no network, no model.
// A headline is the line a reader takes away, so every number in it needs
// a source the reader can inspect, or an estimate with its basis.
const { hasSource } = require('./provenance')

const MAX_WORDS = 25
const BLOCK_RE = /^##\s+(Status|Exec narrative)\s+-\s+(\d{4}-\d{2}-\d{2})/i
const HEADLINE_RE = /^\s*(?:[-*]\s*)?\*\*(Headline|Governing thought):\*\*\s*(.*)$/i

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

const CITE_RE = /\[(?:source|grade|estimate)\s*:[^\]]*\]|\(([^()]*)\)/gi
const isCitation = (all, inner) => inner === undefined
  ? !/^\[\s*estimate\s*:\s*\]/i.test(all)
  : hasSource(`(${inner})`) || /^\s*estimate\s*:\s*\S/i.test(inner)

// Split the headline at each citation. A citation backs the figures written
// before it, back to the previous citation; figures after it need their own.
function segments(raw) {
  const out = []
  let last = 0
  for (const m of raw.matchAll(CITE_RE)) {
    const cited = isCitation(m[0], m[1])
    const grade = m[1] !== undefined && /^\s*[ABCE]\s*$/.test(m[1])
    if (!cited && !grade) continue
    out.push({ text: raw.slice(last, m.index), cited })
    last = m.index + m[0].length
  }
  out.push({ text: raw.slice(last), cited: false })
  return out
}

// Text a reader sees as the claim: citations, grades and markup removed.
function claimText(raw) {
  return segments(raw).map(s => s.text).join(' ')
    .replace(/[*`_]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?'
const DATE_RES = [
  /\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/g,
  /\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/g,
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}(?:\\s+\\d{4})?`, 'gi'),
  new RegExp(`\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?\\b`, 'gi'),
]
// A four-digit year is a time frame only after a time word, never after a
// currency sign or before a unit.
const YEAR_RE = new RegExp(`\\b(?:in|by|since|until|till|from|before|after|during|through|of|to|for|end|q[1-4]|h[12]|fy|${MONTH})\\s+(?:19|20)\\d{2}\\b(?!\\s*(?:%|k\\b|m\\b|hours?|hrs?|h\\b|mins?|minutes?|seconds?|secs?|days?|users?|rows?|tickets?|calls?|alerts?|cases?|transactions?|payments?|customers?|people|staff|engineers?|errors?|incidents?|dollars?|usd|eur|gbp))`, 'gi')

// Numbers that make a claim. Dates, years, quarters and week labels set the
// time frame; they are not measurements.
function claimNumbers(text) {
  let t = text
  for (const re of DATE_RES) t = t.replace(re, ' ')
  t = t
    .replace(YEAR_RE, m => m.replace(/\d{4}$/, ' '))
    .replace(/\b(?:week|wk|day|sprint|phase|step|option)\s*\d+\b/gi, ' ')
    .replace(/\b[WQH]\d{1,2}\b/g, ' ')
    .replace(/\bFY\s?\d{2,4}\b/gi, ' ')
    .replace(/^\s*\d+[.)]\s+/, ' ')
  return [...new Set(t.match(/\d[\d,.]*%?/g) || [])].map(n => n.replace(/[.,]+$/, ''))
}

function lintHeadline(raw) {
  const issues = []
  const claim = claimText(raw)
  const words = claim ? claim.split(' ').filter(w => /\w/.test(w)).length : 0
  if (!words) issues.push('headline is empty')
  if (words > MAX_WORDS) issues.push(`${words} words (max ${MAX_WORDS}); keep the meaning, move detail to the body`)
  // Sources written without brackets (a bare URL or file name) back the whole line.
  const bare = hasSource(raw.replace(CITE_RE, ' '))
  for (const seg of segments(raw)) {
    if (seg.cited || bare) continue
    for (const n of claimNumbers(seg.text.replace(/[*`_]/g, ''))) issues.push(`number "${n}" has no source; add [source: ...], a record file, or (estimate: basis) after it`)
  }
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
