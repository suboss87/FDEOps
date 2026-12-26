'use strict'

const DEFAULT_BYTES = 16384
const MIN_BYTES = 4096
const MAX_BYTES = 65536
const OMITTED = '\n[Excerpt truncated; retrieve the source before relying on omitted details.]'

// A byte ceiling is deterministic across hosts. It is deliberately not called
// a token count: tokenization varies by model and language.
function clipUtf8(text, bytes) {
  if (Buffer.byteLength(text) <= bytes) return text
  const buf = Buffer.from(text)
  let end = Math.max(0, bytes)
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end--
  return buf.subarray(0, end).toString('utf8')
}
// Masking aliases must stay whole so they remain recognizable and reversible.
function clipMaskedUtf8(text, bytes) {
  const clipped = clipUtf8(text, bytes)
  if (clipped === text) return text
  const open = clipped.lastIndexOf('[[')
  return open > clipped.lastIndexOf(']]') ? clipped.slice(0, open) : clipped
}
// Character-count cut for display lines. Never leaves part of a [[kind:hex]]
// alias: a cut inside one (or after a lone "[") drops back to before it.
function clipAliasSafe(text, chars) {
  text = String(text)
  if (text.length <= chars) return text
  let cut = text.slice(0, Math.max(0, chars))
  const open = cut.lastIndexOf('[[')
  if (open !== -1 && open > cut.lastIndexOf(']]')) cut = cut.slice(0, open)
  else if (cut.endsWith('[') && text[cut.length] === '[') cut = cut.slice(0, -1)
  return cut
}
function budgetArgs(args, defaultBytes = DEFAULT_BYTES) {
  const rest = [...args]
  let maxBytes = defaultBytes
  const at = rest.indexOf('--max-bytes')
  if (at !== -1) {
    const raw = rest[at + 1]
    maxBytes = Number(raw)
    if (!/^\d+$/.test(raw || '') || !Number.isSafeInteger(maxBytes) || maxBytes < MIN_BYTES || maxBytes > MAX_BYTES) {
      throw new Error(`--max-bytes must be an integer from ${MIN_BYTES} to ${MAX_BYTES}`)
    }
    rest.splice(at, 2)
    if (rest.includes('--max-bytes')) throw new Error('supply --max-bytes only once')
  }
  return { args: rest, maxBytes }
}
function boundedSections(sections, maxBytes = DEFAULT_BYTES) {
  const footer = '\n\nCONTEXT: selected excerpts, not the complete record or proof of approval. Use fde recall <topic> for relevant evidence. If policy or constraints are truncated, retrieve them before acting. Verify conflicting decisions.\n'
  let out = ''
  const filled = sections.filter(s => s && s.trim())
  // Preserve complete packets before allocating fair shares to oversized ones.
  const complete = filled.join('\n\n') + footer
  if (Buffer.byteLength(complete) <= maxBytes) return complete
  for (let i = 0; i < filled.length; i++) {
    const available = maxBytes - Buffer.byteLength(out + footer) - 2
    const share = Math.max(0, Math.floor(available / (filled.length - i)))
    const text = filled[i]
    // A truncation marker also consumes the budget. If the fair share cannot
    // fit one, stop with one marker instead of overflowing for every section.
    if (Buffer.byteLength(text) > share && share < Buffer.byteLength(OMITTED)) {
      out += (out ? '\n\n' : '') + clipUtf8(text, Math.max(0, available - Buffer.byteLength(OMITTED))) + clipUtf8(OMITTED, Math.max(0, available))
      break
    }
    const next = Buffer.byteLength(text) <= share ? text : clipUtf8(text, Math.max(0, share - Buffer.byteLength(OMITTED))) + OMITTED
    out += (out ? '\n\n' : '') + next
  }
  return out + footer
}

// The pre-compaction snapshot copies recent decisions and open risks into
// context.md. Each copy would match a search again and crowd out other records,
// so searches skip it; decisions.md and risks.md hold the originals. Lines are
// blanked, not removed, so line numbers stay true.
function blankPreservedCopies(text) {
  const lines = String(text || '').split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (!/^\[fdeops context preserved at \S+\]$/.test(lines[i].trim())) continue
    // The copied decisions can hold a "---" of their own: the block ends after
    // its "Open risks:" part, at the closing line or the first empty line.
    let end = i + 1
    while (end < lines.length && lines[end].trim() !== 'Open risks:' && !/^\[fdeops context preserved at /.test(lines[end])) end++
    if (end >= lines.length || lines[end].trim() !== 'Open risks:') continue
    end++
    while (end < lines.length && lines[end].trim() && lines[end].trim() !== '---' && !/^#{1,6}\s/.test(lines[end])) end++
    for (; i < end; i++) lines[i] = ''
  }
  return lines.join('\n')
}

// Literal, client-scoped lexical retrieval. Retain independently matching
// records, including conflicting/older ones; recency never means truth.
function recallSections(documents, query, maxHits = 12, outputText = text => text) {
  const words = [...new Set(query.toLocaleLowerCase().split(/\s+/).filter(Boolean))].slice(0, 16)
  const hits = []
  for (const { file, text } of documents) {
    const lines = text.split('\n')
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const lower = line.toLocaleLowerCase()
      const score = words.reduce((n, word) => n + Number(lower.includes(word)), 0)
      if (!score) continue
      const first = Math.max(0, i - 1)
      const last = Math.min(lines.length, i + 3)
      const excerpt = lines.slice(first, last).map(outputText).map(l => Buffer.byteLength(l) <= 1024 ? l : clipUtf8(l, 900) + OMITTED).join('\n')
      hits.push({ file, line: first + 1, end: last, score, text: excerpt.trim() })
    }
  }
  hits.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file) || b.line - a.line)
  // Round-robin files, taking recent and older matches so a long topic does
  // not hide its latest change or original constraint. Omission stays explicit.
  const groups = new Map()
  for (const hit of hits) {
    if (!groups.has(hit.file)) groups.set(hit.file, [])
    groups.get(hit.file).push(hit)
  }
  const selected = []
  let oldest = false
  while (selected.length < maxHits && [...groups.values()].some(g => g.length)) {
    for (const group of groups.values()) {
      if (group.length && selected.length < maxHits) selected.push(oldest ? group.pop() : group.shift())
    }
    oldest = !oldest
  }
  return {
    total: hits.length,
    sections: selected.map(h => `${h.file}:${h.line}-${h.end} (lines in redacted view)\n${h.text}`),
  }
}
// Extract one optional unindented H2 section without losing nested headings. Last occurrence
// wins, including an empty one that clears older progress. Input is sanitized.
function implementationCheckpoint(text) {
  const lines = String(text || '').split('\n')
  const retained = []
  let checkpoint = ''
  let active = false
  let body = []
  let fence = null
  for (const line of lines) {
    let heading = null
    if (fence) {
      if (new RegExp(`^[\\t ]*${fence.char}{${fence.length},}[\\t ]*$`).test(line)) fence = null
    } else {
      // Track list fences too so their closing line cannot open a new block.
      const opening = line.match(/^ {0,3}(?:(?:[-+*]|\d{1,9}[.)])[\t ]+)?(`{3,}|~{3,})(.*)$/)
      if (opening && (opening[1][0] !== '`' || !opening[2].includes('`'))) {
        fence = { char: opening[1][0], length: opening[1].length }
      } else {
        // Record sections start at column zero; list/container examples are content.
        heading = line.match(/^(#{1,2})(?:[\t ]+|$)(.*)$/)
      }
    }
    if (heading) {
      if (active) checkpoint = body.join('\n').trim()
      active = heading[1] === '##' && /^Implementation checkpoint$/i.test(heading[2].replace(/[\t ]+#+[\t ]*$/, '').trim())
      body = []
      if (active) continue
    }
    if (active) body.push(line)
    else retained.push(line)
  }
  if (active) checkpoint = body.join('\n').trim()
  return { checkpoint, remaining: retained.join('\n') }
}
module.exports = { DEFAULT_BYTES, clipUtf8, clipMaskedUtf8, clipAliasSafe, budgetArgs, boundedSections, blankPreservedCopies, recallSections, implementationCheckpoint }
