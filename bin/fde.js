#!/usr/bin/env node
/**
 * fde - the deterministic core of fdeops.
 * Real tool, no AI required: recon, memory ops, portfolio status.
 * The @fde skill calls these for mechanics and adds judgment on top.
 *
 * Security note: every execSync below runs a FIXED constant command
 * (git introspection only). User input never reaches a shell - file
 * writes go through fs, and search terms through an escaped RegExp.
 *
 *   fde scan                day-1 recon of the cwd repo (facts, no opinions)
 *   fde resume              find this workspace's engagement, print bounded context
 *   fde resume --full       same, but the complete context.md (no bound)
 *   fde resume --init <n>   create + bind an engagement for this workspace
 *   fde triage              deterministic TRIAGE block (hooks / Cursor entry)
 *   fde log <type> <text>   structured append (decision|risk|delivery|contact)
 *   fde log accept|person   ledger acceptance row; stakeholders people-table row
 *   fde debrief [file]      meeting notes → structured memory (stdin if no file)
 *   fde debrief --smart     propose routing from messy notes; --apply commits it
 *   fde debrief --date D    date entries with the meeting date D (YYYY-MM-DD)
 *   fde prep [label]        grounded walk-in brief from existing .fde/ only
 *   fde doctor              deterministic memory lint (stale signals, gaps)
 *   fde tidy [--apply]      propose safe consolidations; apply only with --apply (was: garden)
 *   fde ingest …            stage → propose → apply pull sink (.inbox/; never auto-writes .fde/)
 *   fde owner [set …]       who keeps this engagement record
 *   fde receipts <term>     "what did we agree?" - search memory with dates
 *   fde lint [file]         check readout/exec headlines: sources on numbers, <=25 words
 *   fde capture             session-end snapshot → context.md (hooks use this)
 *   fde preserve            pre-compaction context snapshot (hook-internal; hooks use this)
 *   fde status [--all]      value ledger first, then trust (pass --all for portfolio)
 *   fde dashboard [--all] [--open] [--out <path>]  bound fieldbook, or all (--all)
 *   fde vault               derived Obsidian vault of the fieldbook (disposable; --redacted)
 */
const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')
const { execSync, execFileSync } = require('child_process')
const { createMemoryApi } = require('./lib/memory')
const { pendingSummary, pendingItems } = require('./lib/follow-through')
const { createTrustApi } = require('./lib/trust')
const vault = require('./lib/vault')
const context = require('./lib/context')
const { sourceReference, sourceReferences, hasSource, datedDecisions } = require('./lib/provenance')
const { deliverySummary } = require('./lib/delivery-gaps')
const graphLib = require('./lib/graph')

const HOME = os.homedir()
// FDEOPS_ENGAGEMENTS_ROOT isolates init/status/dashboard (and the registry) for
// dogfood/simulations. Default remains ~/fde-engagements.
// How the person started this CLI. Through `npx fdeops` (bin/install.js) there
// may be no `fde` on PATH, so the next command it prints must use that form. It
// names this version: a bare `npx fdeops` can run an older global copy.
const FDE = require.main === module ? 'fde' : `npx fdeops@${require('../package.json').version}`
const ENGAGEMENTS_ROOT = ((process.env.FDEOPS_ENGAGEMENTS_ROOT || '').trim().replace(/^~/, HOME))
  || path.join(HOME, 'fde-engagements')
const REGISTRY = path.join(ENGAGEMENTS_ROOT, '.registry')
const masking = require('./lib/masking').createMasking(ENGAGEMENTS_ROOT)
const riskAge = require('./lib/risk-age')
const setup = require('./lib/setup')
const setupStore = setup.createSetup(ENGAGEMENTS_ROOT)
let preferences = setup.DEFAULTS
function contextBudget(args) {
  return context.budgetArgs(args, preferences.context === 'compact' ? 4096 : 16384)
}
function portfolioView(args) {
  if (args.includes('--all') && args.includes('--current')) throw new Error('Choose --all or --current, not both.')
  return args.includes('--all') || (!args.includes('--current') && preferences.view === 'portfolio')
}
// Display cuts keep masking aliases whole ([[term:...]] is a protocol token).
const clipLine = (text, chars) => context.clipAliasSafe(text, chars)
function maskDisplay(text) {
  return ['dashboard', 'vault'].includes(process.argv[2]) && preferences.privacy !== 'reports' ? String(text) : masking.mask(text)
}
// Classify the original record first; aliases must never become evidence or a signer.
function maskReport(value) {
  if (preferences.privacy !== 'reports') return value
  if (typeof value === 'string') return masking.mask(value)
  if (Array.isArray(value)) return value.map(maskReport)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, maskReport(item)]))
  return value
}
function maskedSections(sections, maxBytes = context.DEFAULT_BYTES, heading = '') {
  // Reserve identity before sharing the remaining budget between excerpts.
  // Pathological path lengths remain explicitly clipped rather than exhausting policy space.
  const maskedHeading = masking.mask(heading)
  const prefix = heading ? (Buffer.byteLength(maskedHeading) <= 1024 ? maskedHeading
    : context.clipMaskedUtf8(maskedHeading, 900) + '\n[Identity path truncated; use fde resume --bind to inspect.]') + '\n\n' : ''
  return prefix + context.boundedSections(sections.map(text => masking.mask(text)), maxBytes - Buffer.byteLength(prefix))
}
const DEBRIEF_MAX_BYTES = 256 * 1024
const CODE_EXT = ['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.tsx', '.jsx', '.py', '.java', '.go', '.rb', '.cs', '.php']
function isTestCodeFile(file, cwd) {
  if (!CODE_EXT.includes(path.extname(file))) return false
  const parts = path.relative(cwd, file).split(path.sep)
  const name = path.basename(parts.pop(), path.extname(file))
  return parts.some(part => /^(?:tests?|specs?|__tests__)$/i.test(part))
    || /(?:^|[._-])(?:test|spec)(?:[._-]|$)/i.test(name)
    || /(?:Tests?|Specs?)$/.test(name)
}
const CONF_EXT = CODE_EXT.concat(['.env', '.yaml', '.yml', '.json'])
// Bare "inference" is banned here: TypeScript codebases are full of "type
// inference" comments and the false positives poison the day-1 questions.
const AI_CODE_RE = /openai|anthropic|\bllm\b|gpt-|claude|embedding|vector store|model inference|inference (?:api|endpoint|server|engine)/i
// one routing table for structured appends - cmdLog and cmdDebrief share it
const LOG_FILES = { decision: 'decisions.md', risk: 'risks.md', delivery: 'delivery.md', contact: 'stakeholders.md' }

// constant-command runner - never receives user input
function sh(cmd, cwd) {
  try {
    return execSync(cmd, { cwd: cwd || process.cwd(), stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }).toString().trim()
  } catch (_) { return '' }
}

// Hex hashes only - never a shell. True when olderHash is an ancestor of newerHash.
function gitIsAncestor(eng, olderHash, newerHash) {
  if (!olderHash || !newerHash || olderHash === newerHash) return false
  if (!/^[0-9a-f]{7,64}$/i.test(olderHash) || !/^[0-9a-f]{7,64}$/i.test(newerHash)) return false
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', olderHash, newerHash], {
      cwd: eng, stdio: 'ignore', timeout: 15000,
    })
    return true
  } catch (_) { return false }
}

function gitLogHash(eng, args, format = '%H') {
  try {
    return execFileSync('git', ['log', '-1', `--format=${format}`, ...args], {
      cwd: eng, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000,
    }).trim()
  } catch (_) { return '' }
}

// The memory commit that introduced the current copy of a line in a record
// file: { hash, day }, or null when unsure. Sure means the text occurs exactly
// once in the working file and once in the last commit, so the last commit
// that changed its count is the one that wrote this copy.
function introducedIn(eng, file, text) {
  const t = String(text || '').trim()
  if (!eng || !file || !t) return null
  const count = s => String(s || '').split(t).length - 1
  try {
    if (count(fs.readFileSync(path.join(eng, file), 'utf8')) !== 1) return null
    const opts = { cwd: eng, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }
    if (count(execFileSync('git', ['show', `HEAD:${file}`], opts)) !== 1) return null
    const out = execFileSync('git', ['log', '-1', '--format=%H %cs', `-S${t}`, '--', file], opts).trim()
    const m = out.match(/^([0-9a-f]{7,64}) (\d{4}-\d{2}-\d{2})$/)
    if (!m) return null
    // That commit must add the line (0 copies before it), not remove a copy.
    let before = ''
    try { before = execFileSync('git', ['show', `${m[1]}^:${file}`], opts) } catch (_) { before = '' }
    return count(before) === 0 ? { hash: m[1], day: m[2] } : null
  } catch (_) { return null }
}
// A word from the record or a repo path inside a suggested command: anything
// a shell could read as syntax becomes "_".
const shellSafeWord = s => String(s || '').replace(/[^\w.\-]/g, '_')

function slugify(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'engagement'
}

// Walk the repo collecting candidate files. Hard caps keep scan fast on monorepos.
function walk(dir, exts, cap) {
  const out = []
  const skip = new Set(['node_modules', '.git', 'dist', 'build', 'vendor', '.next', 'target', '__pycache__'])
  ;(function rec(d) {
    if (out.length >= cap) return
    let entries
    try { entries = fs.readdirSync(d, { withFileTypes: true }) } catch (_) { return }
    for (const e of entries) {
      if (out.length >= cap) return
      if (e.name.startsWith('.') && e.name !== '.env') continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) { if (!skip.has(e.name)) rec(p) }
      else if (exts.includes(path.extname(e.name)) || e.name === '.env') {
        try { if (fs.statSync(p).size <= 1024 * 1024) out.push(p) } catch (_) {}
      }
    }
  })(dir)
  return out
}

function grepFiles(files, regex, cap) {
  const hits = []
  for (const f of files) {
    if (hits.length >= cap) break
    let text
    try { text = fs.readFileSync(f, 'utf8') } catch (_) { continue }
    const lines = text.split('\n')
    for (let i = 0; i < lines.length && hits.length < cap; i++) {
      if (regex.test(lines[i])) hits.push({ file: path.relative(process.cwd(), f), line: i + 1, text: clipLine(maskDisplay(lines[i].trim()), 120) })
    }
  }
  return hits
}

// ---------- engagement resolution (zero-ceremony order) ----------

// Registry lines are "<absolute workspace path> <slug>". A hand-edited or
// truncated file used to parse into nonsense bindings (a line with no space
// yielded a workspace missing its last character), so every binding a workspace
// could match on silently disappeared behind "NO ENGAGEMENT". Skip what cannot
// be a binding and say so once.
let registryWarned = false
function readRegistry() {
  let raw
  // Regular files only: a fifo here blocked `fde resume --init` on open.
  try { if (!fs.lstatSync(REGISTRY).isFile()) return [] } catch (_) { return [] }
  try { raw = fs.readFileSync(REGISTRY, 'utf8') } catch (_) { return [] }
  const entries = []
  let skipped = 0
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    const i = line.lastIndexOf(' ')
    const workspace = i > 0 ? line.slice(0, i) : ''
    const slug = i > 0 ? line.slice(i + 1).trim() : ''
    if (!workspace || !slug || !path.isAbsolute(workspace)) { skipped++; continue }
    entries.push({ workspace, slug })
  }
  if (skipped && !registryWarned) {
    registryWarned = true
    process.stderr.write(
      `⚠ ${skipped} unreadable line(s) in ${REGISTRY} ignored - expected "<workspace path> <slug>" per line.\n` +
      '  re-bind this workspace with: fde resume --init <name>\n'
    )
  }
  return entries
}

function resolveEngagement(opts = {}) {
  // opts.forWrite: memory mutations (log/debrief/capture) require an intentional
  // bind - env, registry, pointer, or in-repo .fde. Basename matching is
  // read-only convenience; writing on a folder-name guess contaminates clients.
  const forWrite = !!opts.forWrite
  const accept = (p) => acceptEngagementPath(p, { forWrite })
  // 1) explicit env (back-compat: accept old FDEOS_ENGAGEMENT too). An override
  // that cannot be honored is never silently ignored: falling through to the
  // registry would route this client's note into whichever engagement the
  // workspace happens to be bound to. A bare slug is accepted too - it is what
  // an FDE types - but only when it resolves under the engagements root.
  const envRaw = process.env.FDEOPS_ENGAGEMENT || process.env.FDEOS_ENGAGEMENT || ''
  const env = envRaw.replace(/^~/, HOME).trim()
  // A value that is all whitespace is a variable someone meant to set - usually
  // an empty expansion. Treating it as unset filed the note under whichever
  // engagement the workspace was bound to, silently.
  if (!env && envRaw) {
    process.stderr.write(
      'FDEOPS_ENGAGEMENT is set to whitespace - that names no engagement.\n' +
      '  set it to an engagement, or unset it to use this workspace\'s binding.\n'
    )
    return null
  }
  if (env) {
    // A relative value resolves against whatever directory the agent happened
    // to start in - `FDEOPS_ENGAGEMENT=..` accepted the parent folder and put
    // memory there. Absolute path, ~ path, or bare slug; nothing in between.
    const looksLikePath = env.includes(path.sep) || env.includes('/') || env.startsWith('.')
    if (looksLikePath && !path.isAbsolute(env)) {
      process.stderr.write(
        `FDEOPS_ENGAGEMENT must be an absolute path or a bare engagement slug - got "${env}".\n` +
        `  e.g. ${path.join(ENGAGEMENTS_ROOT, '<client>', '.fde')}  or just <client>\n`
      )
      return null
    }
    if (looksLikePath) {
      // Pointing at the engagement folder instead of its .fde used to create a
      // second, git-less memory beside the real one - same client, split record.
      const nested = accept(path.join(env, '.fde'))
      if (nested) return nested
      const ok = accept(env)
      if (ok) return ok
    } else {
      // slugify() falls back to the literal "engagement" for a value with no
      // slug characters at all ("???"), which used to resolve onto a real
      // engagement nobody named. A name that slugifies to nothing names nothing.
      if (!/[a-z0-9]/i.test(env)) {
        process.stderr.write(
          `FDEOPS_ENGAGEMENT is set to "${env}", which is not an engagement name.\n` +
          '  refusing to guess - fix or unset the variable.\n' +
          '  list what exists: fde status --all\n'
        )
        return null
      }
      const slugDir = path.join(ENGAGEMENTS_ROOT, slugify(env), '.fde')
      const asSlug = accept(slugDir)
      if (asSlug) return asSlug
      process.stderr.write(
        `FDEOPS_ENGAGEMENT is set to "${env}" but no engagement memory is there.\n` +
        `  looked at: ${slugDir}\n` +
        '  refusing to fall back to another engagement - fix or unset the variable.\n' +
        '  list what exists: fde status --all\n'
      )
      return null
    }
    process.stderr.write(
      `FDEOPS_ENGAGEMENT is set to "${env}" but no engagement memory is there.\n` +
      `  looked at: ${env}\n` +
      '  refusing to fall back to another engagement - fix or unset the variable.\n' +
      '  list what exists: fde status --all\n'
    )
    return null
  }
  // 2) workspace registry binding (written by resume --init). Match the cwd OR
  // any ancestor of it - FDEs run commands from src/, packages/api/, etc., not
  // just the repo root where they bound. Nearest (deepest) registered ancestor
  // wins, exactly like git searching upward for .git. `startsWith(workspace +
  // sep)` requires a true path-boundary ancestor, so /work/repo-2 never matches
  // a binding on /work/repo. Kept in lockstep with registry_engagement_dir in
  // hooks/session-start, session-stop, pre-compact.
  const cwd = process.cwd()
  const reg = readRegistry()
    .filter(r => cwd === r.workspace || cwd.startsWith(r.workspace + path.sep))
    .sort((a, b) => b.workspace.length - a.workspace.length)[0]
  if (reg) {
    const ok = accept(path.join(ENGAGEMENTS_ROOT, reg.slug, '.fde'))
    if (ok) return ok
  }
  // 3) global pointer file (back-compat: try old FDEOS-CLAUDE.md too)
  for (const ptrName of ['FDEOPS-CLAUDE.md', 'FDEOS-CLAUDE.md']) {
    try {
      const ptr = fs.readFileSync(path.join(HOME, '.claude', ptrName), 'utf8')
      const m = ptr.match(/^(?:FDEOPS|FDEOS)_ENGAGEMENT=(.+)$/m)
      if (m) {
        const ok = accept(m[1].trim().replace(/^~/, HOME))
        if (ok) return ok
      }
    } catch (_) {}
  }
  // 4) workspace dir name matches an engagement slug. Read-only convenience.
  // NEVER a write target - an unbound checkout named like a client must not
  // append into that client's memory.
  const slugGuess = slugify(path.basename(cwd))
  const guess = path.join(ENGAGEMENTS_ROOT, slugGuess, '.fde')
  if (fs.existsSync(guess)) {
    if (forWrite) {
      process.stderr.write(
        `no binding for this workspace - folder name matched "${slugGuess}" but writes require an explicit bind.\n` +
        `run: ${FDE} resume --init ${slugGuess}\n` +
        ` or: export FDEOPS_ENGAGEMENT=${guess}\n`
      )
      return null
    }
    const ok = accept(guess)
    if (ok) {
      process.stderr.write(`⚠ resolved engagement by directory name ("${slugGuess}"), not a saved binding (read-only). If this is the right client, run \`${FDE} resume --init ${slugGuess}\` here to bind it before logging or debriefing.\n`)
      return ok
    }
  }
  // 5) in-repo .fde (engagement-approved only)
  const inRepo = accept(path.join(cwd, '.fde'))
  if (inRepo) return inRepo
  return null
}

// Engagement memory must be a directory. A file named .fde used to yield a
// healthy-looking green TRIAGE then raw ENOTDIR on write - refuse loudly.
function acceptEngagementPath(p, opts = {}) {
  if (!p || !fs.existsSync(p)) return null
  try {
    const st = fs.statSync(p)
    if (st.isDirectory()) return p
    const msg =
      `engagement path is not a directory (memory missing/broken): ${p}\n` +
      '  repair: remove that file, then re-run: fde resume --init <name>'
    console.error(msg)
    if (opts.forWrite) process.exit(1)
    return null
  } catch (e) {
    if (opts.forWrite) failFs(e, 'open', p)
    return null
  }
}

function templatesDir() {
  for (const c of [path.join(__dirname, '..', 'templates', '.fde'), path.join(__dirname, 'templates', '.fde')]) {
    if (fs.existsSync(c)) return c
  }
  return null
}

// ---------- shared engagement signals (one source of truth) ----------

// Regular files only: a fifo left in a memory slot used to block the whole CLI
// on open (doctor/resume/triage hung forever), and a directory threw EISDIR.
function readEng(eng, f) {
  const abs = path.join(eng, f)
  try { if (!fs.lstatSync(abs).isFile()) return '' } catch (_) { return '' }
  try { return fs.readFileSync(abs, 'utf8') } catch (_) { return '' }
}

// Redact private notes and template hints from every model-facing read.
// Also strip terminal control chars so poisoned memory cannot smuggle ANSI
// into triage/prep/status (C0/C1 except tab/LF/CR).
function stripControlChars(s) {
  return String(s || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '')
}

const PRIVATE_MARKER = '(private - redacted)'
// Openers tolerate whitespace and attributes (<private >, <private data-x="1">)
// so a near-miss tag still seals instead of failing open.
const PRIVATE_TAG = /<\s*(\/\s*)?private\b[^>\r\n]*(?:>|(?=\r?\n|$))/gi

// Depth-aware split of a markdown body into public text and sealed blocks. A
// nested block seals to the outermost close, an unclosed one seals to EOF, and a
// stray close is dropped - a regex pair cannot do any of those safely.
// HTML comments go first: template hints and pasted notes hide content there, and
// `clean` is what debrief/ingest preview to a human and route into memory.
// opts.sealDangling seals an unterminated `<!--` to EOF. Only untrusted input
// gets that: on the read path a stray `<!--` already stored in memory would
// otherwise hide every line after it from every view.
function splitPrivate(md, opts = {}) {
  let text = stripControlChars(String(md || '')).replace(/<!--[\s\S]*?-->/g, '')
  if (opts.sealDangling) text = text.replace(/<!--[\s\S]*$/, '')
  const blocks = []
  let out = ''
  let cursor = 0
  let depth = 0
  let start = 0
  let m
  PRIVATE_TAG.lastIndex = 0
  while ((m = PRIVATE_TAG.exec(text))) {
    const closing = Boolean(m[1])
    if (!closing) {
      if (depth === 0) {
        out += text.slice(cursor, m.index)
        start = m.index
      }
      depth++
    } else if (depth > 0) {
      depth--
      if (depth === 0) {
        blocks.push(text.slice(start, m.index + m[0].length))
        out += PRIVATE_MARKER
        cursor = m.index + m[0].length
      }
    } else {
      out += text.slice(cursor, m.index)
      cursor = m.index + m[0].length
    }
  }
  if (depth > 0) {
    blocks.push(text.slice(start))
    out += PRIVATE_MARKER
  } else {
    out += text.slice(cursor)
  }
  return { clean: out, blocks }
}

// Any opener or closer, in the same tolerant form PRIVATE_TAG reads.
function hasPrivateTag(text) {
  return /<\s*\/?\s*private\b/i.test(stripControlChars(String(text || '')))
}

function stripPrivate(md) {
  return stripControlChars(splitPrivate(md).clean)
}

// Persisted blocks must be balanced. splitPrivate() seals an unclosed block to
// EOF and hands it back exactly as written; storing that would leave a dangling
// opener that swallows every note appended to the file afterwards.
function sealedText(blocks) {
  return blocks.map((b) => {
    let open = 0
    let m
    PRIVATE_TAG.lastIndex = 0
    while ((m = PRIVATE_TAG.exec(b))) {
      if (m[1]) open = Math.max(0, open - 1)
      else open++
    }
    // Balance by count, not by suffix: one block can hold several unclosed
    // openers, and each needs its own closer or the tail still dangles.
    return `${b}\n${'</private>\n'.repeat(open)}`
  }).join('')
}

// Unbalanced markers do not leak a sealed block, but they change what is public:
// a stray `</private>` leaves the text after it in the clear, and a forgotten
// closer seals everything appended later. Counts only - never the content.
function privateMarkerImbalance(md) {
  const text = stripControlChars(String(md || ''))
  let depth = 0
  let unclosed = 0
  let stray = 0
  let m
  PRIVATE_TAG.lastIndex = 0
  while ((m = PRIVATE_TAG.exec(text))) {
    if (!m[1]) depth++
    else if (depth > 0) depth--
    else stray++
  }
  unclosed = depth
  return { unclosed, stray }
}

// Read + redact in one step - the default way dashboard code should ever touch
// a markdown file, so a forgotten stripPrivate() call can't leak a <private> block.
function readClean(eng, f) { return stripPrivate(readEng(eng, f)) }

// CLI-owned append-only mirror of [signal:x] lines. Survives an agent rewrite
// that drops stakeholders.md "## Signal history" - skill discipline still
// matters, but CLI-logged trust tokens must not vanish with the markdown.
const SIGNAL_LEDGER = '.signal-ledger'
const LAST_WRITE = '.last-write'

// Heuristic secret shapes - warn/block CLI writes so a wrong-client paste is not silent.
// Not a scanner product; high-signal patterns an FDE actually pastes by mistake.
const SECRET_PATTERNS = [
  { name: 'AWS access key id', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'GitHub token', re: /\bghp_[A-Za-z0-9]{20,}\b/ },
  { name: 'GitHub fine-grained token', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: 'AI provider key', re: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'PEM private key', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'Bearer token', re: /\bBearer\s+[A-Za-z0-9._\-]{20,}\b/ },
  { name: 'database URL', re: /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:]+:[^/\s@]+@/i },
  { name: 'secret assignment', re: /\b(?:api[_-]?key|secret|password)[ \t]*=[ \t]*(?:"(?:\\.|[^"\\\r\n])+"?|'(?:\\.|[^'\\\r\n])+'?|[^\s"']+)/i },
]

function findSecretHit(text) {
  for (const p of SECRET_PATTERNS) {
    if (p.re.test(String(text))) return p.name
  }
  return null
}

function refuseSecret(kind, hit) {
  console.error(
    `refused: ${kind} looks like a ${hit}.\n` +
    `Do not log credentials into engagement memory. Redact first, or pass --force if this is intentional.\n` +
    `If you already wrote one: fde log --undo (last write) or fde redact <term> --apply (buried).\n` +
    `Neither erases Git history; rotate any exposed credential.`
  )
}

// .last-write keeps the most recent writes as a stack, so --undo can step back
// more than once. An older single-record file reads as a stack of one.
const UNDO_DEPTH = 10
function readUndoStack(eng) {
  let meta
  try { meta = JSON.parse(fs.readFileSync(path.join(eng, LAST_WRITE), 'utf8')) } catch (_) { return [] }
  if (meta && Array.isArray(meta.stack)) return meta.stack
  return meta && typeof meta === 'object' ? [meta] : []
}
function writeUndoStack(eng, stack) {
  const p = path.join(eng, LAST_WRITE)
  if (!stack.length) { try { fs.unlinkSync(p) } catch (_) {} return }
  atomicWriteFile(p, JSON.stringify({ stack: stack.slice(-UNDO_DEPTH) }) + '\n')
}
function pushUndo(eng, rec, { locked = false } = {}) {
  const write = () => writeUndoStack(eng, [...readUndoStack(eng), rec])
  if (locked) write(); else withFileLock(path.join(eng, LAST_WRITE), write)
}
// Snapshot the files a write may change, so undo can restore exact bytes.
function snapshotFiles(eng, files) {
  const snaps = new Map()
  for (const file of files) {
    const target = path.join(eng, file)
    let st = null
    try { st = fs.lstatSync(target) } catch (_) {}
    // Only regular files: never block on a FIFO or follow a link; the write guard refuses those.
    if (st && !st.isFile()) continue
    snaps.set(target, st ? { bytes: fs.readFileSync(target), mode: st.mode & 0o777 } : null)
  }
  return snaps
}
function undoRecordFrom(eng, snapshots, allowed) {
  const files = {}
  for (const file of allowed) {
    const target = path.join(eng, file)
    if (!snapshots.has(target)) continue
    const before = snapshots.get(target)
    let st = null
    try { st = fs.lstatSync(target) } catch (_) {}
    if (st && !st.isFile()) continue
    const now = st ? fs.readFileSync(target) : null
    if ((before && now && before.bytes.equals(now)) || (!before && !now)) continue
    files[file] = {
      before: before ? before.bytes.toString('base64') : null,
      mode: before ? before.mode : null,
      after: now ? crypto.createHash('sha256').update(now).digest('hex') : null,
    }
  }
  return files
}
function recordLastWrite(eng, file, snapshots, entry) {
  // Inside a debrief, the debrief records one snapshot for all its writes.
  if (debriefTransactionActive) return
  const files = undoRecordFrom(eng, snapshots, [file, SIGNAL_LEDGER])
  if (Object.keys(files).length) pushUndo(eng, { files, label: file, file, entry, at: new Date().toISOString() })
}

function removeExactEntryLine(md, entry) {
  const target = entry.trim()
  const lines = md.split('\n')
  const idx = lines.findIndex(l => l.trim() === target)
  if (idx === -1) return null
  lines.splice(idx, 1)
  while (idx < lines.length && lines[idx] === '') lines.splice(idx, 1)
  return lines.join('\n')
}


// Map Node fs errno codes to one-line field messages - never dump a stack at an FDE.
function formatFsError(err, action, target) {
  const code = err && err.code
  const where = path.basename(String(target || '')) || String(target || 'path')
  if (code === 'ENOSPC') return `cannot ${action} ${where} - disk full`
  if (code === 'ENOTDIR') {
    return `cannot ${action} ${where} - engagement path is not a directory (memory missing/broken); remove the file and re-run fde resume --init`
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return `cannot ${action} ${where} - permission denied (read-only or locked down)`
  }
  if (code === 'ELOOP') return `cannot ${action} ${where} - symlink loop`
  if (code === 'ENOENT') return `cannot ${action} ${where} - path missing`
  return `cannot ${action} ${where}${code ? ` (${code})` : ''}${err && err.message && !code ? ': ' + err.message : ''}`
}

let debriefTransactionActive = false
let activeFileLocks = 0
const ownedDebriefLocks = new Set()

function failFs(err, action, target) {
  if (activeFileLocks || debriefTransactionActive || ownedDebriefLocks.size) throw new Error(formatFsError(err, action, target))
  console.error(formatFsError(err, action, target))
  process.exit(1)
}

// Refuse writes that would follow a symlink out of the engagement tree, or
// block forever on something that is not a file (a fifo in a memory slot hung
// every append). Missing path is fine (new file). Soft mode returns the message
// instead of exiting (session capture must never crash a hook).
function refuseSymlinkWrite(p, opts = {}) {
  try {
    const st = fs.lstatSync(p)
    if (st.isSymbolicLink() || !st.isFile()) {
      const msg = st.isSymbolicLink()
        ? `refused: ${path.basename(p)} is a symlink - write would leave the engagement tree. Replace it with a real file.`
        : `refused: ${path.basename(p)} is not a regular file - remove it and re-run; every write is refused while it is there.`
      if ((activeFileLocks || debriefTransactionActive || ownedDebriefLocks.size) && !opts.soft) throw new Error(msg)
      if (opts.soft) return msg
      console.error(msg)
      process.exit(1)
    }
  } catch (e) {
    if (e.code === 'ENOENT') return null
    if (opts.soft) return formatFsError(e, 'check', p)
    failFs(e, 'check', p)
  }
  return null
}

// Exclusive create lock + retry. Two parallel agent sessions (or hook + CLI)
// appending the same .fde file otherwise interleave/corrupt under load.
function withFileLock(targetPath, fn, opts = {}) {
  if (ownedDebriefLocks.has(targetPath)) return fn()
  if (activeFileLocks || debriefTransactionActive || ownedDebriefLocks.size) opts = { ...opts, soft: true }
  const lockPath = targetPath + '.lock'
  const deadline = Date.now() + 5000
  while (true) {
    let fd
    try {
      fd = fs.openSync(lockPath, 'wx')
    } catch (e) {
      if (e.code === 'EEXIST') {
        if (Date.now() > deadline) {
          const msg = `could not lock ${path.basename(targetPath)} - another writer is active; retry`
          if (opts.soft) throw Object.assign(new Error(msg), { code: 'ELOCKED' })
          console.error(msg)
          process.exit(1)
        }
        // This CLI is synchronous; yield CPU while the other writer finishes.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
        continue
      }
      if (opts.soft) throw e
      failFs(e, 'lock', targetPath)
    }
    // Filesystem failures must unwind this lock instead of exiting in place.
    activeFileLocks++
    try {
      return fn()
    } finally {
      activeFileLocks--
      try { fs.closeSync(fd) } catch (_) {}
      try { fs.unlinkSync(lockPath) } catch (_) {}
    }
  }
}

function atomicWriteFile(p, content, opts = {}) {
  const blocked = refuseSymlinkWrite(p, opts)
  if (blocked) {
    if (opts.soft) throw Object.assign(new Error(blocked), { code: blocked.includes('symlink') ? 'ESYMLINK' : 'EIRREGULAR' })
    return
  }
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`
  try {
    // opts.mode is set at create time: a secret must never exist world-readable,
    // not even for the window between rename and a follow-up chmod.
    fs.writeFileSync(tmp, content, opts.mode ? { mode: opts.mode } : undefined)
    if (opts.mode) fs.chmodSync(tmp, opts.mode)
    fs.renameSync(tmp, p)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch (_) {}
    if (opts.soft) throw e
    failFs(e, 'write', p)
  }
}

function lockedAppendFile(p, text, opts = {}) {
  const blocked = refuseSymlinkWrite(p, opts)
  if (blocked) {
    if (opts.soft) throw Object.assign(new Error(blocked), { code: blocked.includes('symlink') ? 'ESYMLINK' : 'EIRREGULAR' })
    return
  }
  try {
    withFileLock(p, () => { fs.appendFileSync(p, text) }, opts)
  } catch (e) {
    if (opts.soft) throw e
    failFs(e, 'append', p)
  }
}

function rmTreeQuiet(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }) } catch (_) {}
}

// ---------- versioned engagement memory (tamper-evident receipts) ----------
// Each .fde/ is its own git repo. Writes auto-commit. No new npm deps - shell git.
// Skips quietly if git is missing (warn once). Cross-process safety stays on
// withFileLock + atomic rename; this layer is history + attribution, not locking.

const OWNER_FILE = '.owner'
const DEBRIEF_PROPOSE = '.debrief-propose'
// The agent is told to open and rewrite .debrief-propose, so sealed blocks are
// held out of it in an owner-only sidecar that only --apply reads back.
const DEBRIEF_PRIVATE = '.debrief-private'
const DEBRIEF_SEAL = '.debrief-seal'

function gitBinOk() {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore', timeout: 5000 })
    return true
  } catch (_) { return false }
}

function readOwner(eng) {
  try {
    const raw = fs.readFileSync(path.join(eng, OWNER_FILE), 'utf8')
    const name = (raw.match(/^name:\s*(.+)$/m) || [])[1]
    const email = (raw.match(/^email:\s*(.+)$/m) || [])[1]
    if (name && email) return { name: name.trim(), email: email.trim() }
  } catch (_) {}
  return null
}

// Older versions filled .owner from the OS login (`name: <login>`,
// `email: <login>@local`) when git had no identity. That form was never chosen
// by anyone, so it is replaced; an owner someone set stays as it is.
function isAutoLoginOwner(o) {
  let login = ''
  try { login = os.userInfo().username } catch (_) {}
  const logins = [process.env.USER, process.env.LOGNAME, process.env.USERNAME, login].filter(Boolean)
  return logins.includes(o.name) && o.email === `${o.name.replace(/\s+/g, '.').toLowerCase()}@local`
}

function writeOwnerIfMissing(eng) {
  const current = readOwner(eng)
  let chosen = false
  try { chosen = /^source:\s*owner set\s*$/m.test(fs.readFileSync(path.join(eng, OWNER_FILE), 'utf8')) } catch (_) {}
  if (current && (chosen || !isAutoLoginOwner(current))) return current
  // Only an identity the FDE configured (git user.name / user.email, or
  // `fde owner set`). The OS login is not consent to name someone in a
  // customer record, so without a configured name the label is neutral.
  const name = sh('git config user.name') || 'fde'
  const email = sh('git config user.email') || `${String(name).replace(/\s+/g, '.').toLowerCase()}@local`
  if (current && current.name === name && current.email === email) return current
  const body = `name: ${name}\nemail: ${email}\n`
  try {
    withFileLock(path.join(eng, OWNER_FILE), () => {
      atomicWriteFile(path.join(eng, OWNER_FILE), body)
    })
  } catch (_) {
    try { atomicWriteFile(path.join(eng, OWNER_FILE), body) } catch (_) {}
  }
  return { name, email }
}

function authorBracket(eng) {
  const o = writeOwnerIfMissing(eng)
  const id = (o.email.includes('@') ? o.email.split('@')[0] : o.name)
    .replace(/[^\w.-]/g, '')
    .slice(0, 40)
  return id ? `@${id}` : ''
}

function datedEntry(eng, date, text, signal) {
  const who = authorBracket(eng)
  const bits = [`- [${date || 'undated'}]`]
  if (who) bits.push(`[${who}]`)
  if (signal) bits.push(`[signal:${signal}]`)
  bits.push(stripControlChars(text))
  return bits.join(' ')
}

const {
  ensureMemoryGit,
  memoryDirtyManual,
  commitMemory: commitMemoryRaw,
  memoryHead,
  memoryGitHealthy,
} = createMemoryApi({ fs, path, gitBinOk, writeOwnerIfMissing, atomicWriteFile })

// Every memory commit is tied to the undo stack, so --undo only ever takes back
// the latest change. A commit that belongs to the top undo record stamps it with
// its hash. Any other commit (owner set, tidy, redact, session capture) pushes a
// barrier: undo then refuses instead of reaching past it to an older write.
// Hook-driven housekeeping (capture, preserve) is not a user change: it moves
// the top record's commit forward and never blocks undo.
const HOUSEKEEPING_COMMITS = new Set(['session capture', 'context preserve'])
function commitMemory(eng, message, opts = {}) {
  const housekeeping = HOUSEKEEPING_COMMITS.has(String(message || ''))
  const headBefore = housekeeping ? memoryHead(eng) : ''
  const hash = commitMemoryRaw(eng, message, opts)
  if (!hash || /^undo\b/.test(String(message || ''))) return hash
  try {
    withFileLock(path.join(eng, LAST_WRITE), () => {
      const stack = readUndoStack(eng)
      const top = stack[stack.length - 1]
      if (!top) return
      const recFiles = top.files && typeof top.files === 'object' ? Object.keys(top.files) : [top.file].filter(Boolean)
      const committed = Array.isArray(opts.files) ? opts.files : []
      if (!top.head && !top.barrier && recFiles.some(f => committed.includes(f))) top.head = hash
      else if (housekeeping) {
        // Move forward only from the record's own commit. After a hand commit
        // the record keeps its hash, so undo still refuses to cross it.
        if (top.head && headBefore && headBefore === top.head) top.head = hash
        else return
      }
      else stack.push({ barrier: true, label: String(message || 'memory write').slice(0, 72), head: hash, at: new Date().toISOString() })
      writeUndoStack(eng, stack)
    }, { soft: true })
  } catch (_) {}
  return hash
}

// Pull the body under a "## Heading" up to the next "##" (or EOF).
// opts.lastNonEmpty: when duplicate headings exist (common skill trap: template
// "## Next action" left empty, agent appends a second), prefer the last filled
// body so triage/resume do not silently report "(none set)".
function sectionBodies(md, heading) {
  const lines = String(md || '').split('\n')
  const re = new RegExp('^#{1,6}\\s+' + heading + '\\b', 'i')
  const out = []
  for (let i = 0; i < lines.length; i++) {
    if (!re.test(lines[i].trim())) continue
    const body = []
    for (let j = i + 1; j < lines.length; j++) {
      if (/^#{1,6}\s/.test(lines[j].trim())) break
      body.push(lines[j])
    }
    out.push(body.join('\n').trim())
  }
  return out
}

function sectionBody(md, heading, opts) {
  const bodies = sectionBodies(md, heading)
  if (!bodies.length) return ''
  if (!(opts && opts.lastNonEmpty)) return bodies[0]
  return [...bodies].reverse().find(Boolean) || bodies[0]
}

function countSections(md, heading) {
  const re = new RegExp('^#{1,6}\\s+' + heading + '\\b', 'i')
  let n = 0
  for (const raw of String(md || '').split('\n')) {
    if (re.test(raw.trim())) n++
  }
  return n
}

// Remove every "## Heading" section (heading line + body). Used to collapse
// duplicate Next action blocks before writing a single canonical one.
function stripAllSections(md, heading) {
  const lines = String(md || '').split('\n')
  const re = new RegExp('^#{1,6}\\s+' + heading + '\\b', 'i')
  const out = []
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i].trim())) {
      i++
      while (i < lines.length && !/^#{1,6}\s/.test(lines[i].trim())) i++
      i--
      continue
    }
    out.push(lines[i])
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\n*$/, '\n')
}

// Append `entry` as the last line of a "## Heading" section, creating the
// section at end-of-file if it doesn't exist yet. Plain fs.appendFileSync
// would land the entry after ANY later section the agent added (e.g. a
// "## Notes" heading appended after "## Signal history"), silently moving a
// signal token outside the section the reader scans - this keeps it inside
// regardless of what follows.
function appendUnderSection(md, heading, entry) {
  const lines = md.split('\n')
  const start = lines.findIndex(l => new RegExp('^#{1,6}\\s+' + heading + '\\b', 'i').test(l.trim()))
  if (start === -1) {
    const sep = md.length && !md.endsWith('\n') ? '\n' : ''
    return `${md}${sep}\n## ${heading}\n\n${entry}\n`
  }
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#{1,6}\s/.test(lines[i].trim())) { end = i; break }
  }
  const before = lines.slice(0, end)
  const after = lines.slice(end)
  while (before.length > start + 1 && before[before.length - 1].trim() === '') before.pop()
  before.push(entry)
  if (after.length) before.push('')
  return before.concat(after).join('\n')
}

// Shared by cmdLog and cmdDebrief so the two writers can't drift (the earlier
// bug: fde log's format and fde debrief's format both existed, only one of
// them matched what extractStakeholders actually read). A contact entry
// carrying a [signal:x] token - however it got there - lands inside
// "## Signal history"; everything else is a plain end-of-file append.
function appendLogEntry(eng, type, entry, opts = {}) {
  ensureMemoryGit(eng)
  const p = path.join(eng, LOG_FILES[type])
  const snaps = debriefTransactionActive ? null : snapshotFiles(eng, [LOG_FILES[type], SIGNAL_LEDGER])
  if (type === 'contact' && /\[signal:(red|amber|green|left)\]/i.test(entry)) {
    withFileLock(p, () => {
      atomicWriteFile(p, appendUnderSection(readEng(eng, LOG_FILES[type]), 'Signal history', entry))
    })
    // Durable CLI ledger - not rewritten by agent artifact passes.
    lockedAppendFile(path.join(eng, SIGNAL_LEDGER), `${entry}\n`)
  } else if (type === 'risk') {
    withFileLock(p, () => {
      const md = readEng(eng, LOG_FILES[type])
      const retired = md.search(/^#{1,6}\s+Retired\b/im)
      const end = retired < 0 ? md.length : retired
      atomicWriteFile(p, `${md.slice(0, end).trimEnd()}\n\n${entry}\n${retired < 0 ? '' : '\n' + md.slice(end)}`, { soft: true })
    })
  } else {
    lockedAppendFile(p, `\n${entry}\n`)
  }
  if (snaps) recordLastWrite(eng, LOG_FILES[type], snaps, entry)
  if (!opts.skipCommit) {
    const files = [LOG_FILES[type]]
    if (type === 'contact' && /\[signal:(red|amber|green|left)\]/i.test(entry)) files.push(SIGNAL_LEDGER)
    commitMemory(eng, opts.commitMsg || `log ${type}`, { files })
  }
}

const UNDATED_SIGNAL_NOTE = 'undated signal kept as history; pass --date to record it as current'
// A signal entry kept as history on the current signal's date: written before
// the first signal line of that date, so the readers (latest date, then the
// later line) keep the current signal. The CLI ledger is read after
// stakeholders.md, so it gets the entry only before the current line there.
function insertSignalHistory(eng, entry, date, currentText) {
  ensureMemoryGit(eng)
  // Marked, as ledger rows are: a later dated copy is not a replay of it.
  entry = `${entry} ${UNDATED_HISTORY_MARK}`
  const p = path.join(eng, 'stakeholders.md')
  const lp = path.join(eng, SIGNAL_LEDGER)
  const snaps = debriefTransactionActive ? null : snapshotFiles(eng, ['stakeholders.md', SIGNAL_LEDGER])
  const dated = l => /\[signal:(red|amber|green|left)\]/i.test(l) && l.includes(`[${date}]`)
  withFileLock(p, () => {
    const md = readEng(eng, 'stakeholders.md') || '# Stakeholders\n'
    const lines = md.split('\n')
    const head = lines.findIndex(l => /^#{1,6}\s+Signal history\b/i.test(l.trim()))
    let at = -1
    if (head !== -1) {
      for (let i = head + 1; i < lines.length && !/^#{1,6}\s/.test(lines[i].trim()); i++) if (dated(lines[i])) { at = i; break }
    }
    if (at === -1) atomicWriteFile(p, appendUnderSection(md, 'Signal history', entry))
    else { lines.splice(at, 0, entry); atomicWriteFile(p, lines.join('\n')) }
  })
  withFileLock(lp, () => {
    const raw = fs.existsSync(lp) ? fs.readFileSync(lp, 'utf8') : ''
    const lines = raw.split('\n')
    const strip = l => l.replace(/^\s*-\s*\[\d{4}-\d{2}-\d{2}\]\s*/, '').replace(/\[signal:(red|amber|green|left)\]/i, '').replace(/\[@[^\]]+\]/g, '').trim()
    if (!lines.some(l => dated(l) && strip(l) === String(currentText || '').trim())) return
    lines.splice(lines.findIndex(dated), 0, entry)
    atomicWriteFile(lp, lines.join('\n'))
  })
  if (snaps) recordLastWrite(eng, 'stakeholders.md', snaps, entry)
}

// ---------- dashboard content extractors (best-effort, read-only) ----------
// The fieldbook's structured widgets (stakeholders, risks, log, stats) want
// data shapes that .fde/ markdown does not literally carry - it is written by
// hand, in slightly different shapes engagement to engagement. Same spirit as
// computeSignals() above: keyword/pattern heuristics, commented as heuristics,
// degrading to "nothing found" rather than guessing when the shape does not
// match. Never fabricate a number, a name, or a signal that is not in the text.

const PHASES = ['land', 'discover', 'plan', 'ship', 'outcome', 'close']
const PHASE_ALIASES = { build: 'ship', prove: 'outcome' } // legacy names; public map is ship / outcome
const PHASE_LABELS = {
  land: 'Land', discover: 'Discover', plan: 'Plan',
  ship: 'Ship', outcome: 'Outcome', close: 'Close',
}
function canonicalPhase(phase) {
  const p = String(phase).toLowerCase()
  return PHASE_ALIASES[p] || p
}
function phaseLabel(phase) {
  const p = canonicalPhase(phase)
  return PHASE_LABELS[p] || phase
}

// First real (non-blank, non-heading) line of a prose file, bold-label prefix
// stripped ("**Confirmed:** text..." -> "text...") - same spirit as the
// existing topRisk extraction above, just for brief.md/reality.md one-liners.
// An unfilled template line ("**Stated problem:**" with nothing after the
// colon) collapses to '' here, which callers treat as "nothing to show".
function firstLine(md, maxLen) {
  for (const raw of md.split('\n')) {
    const l = maskDisplay(raw).trim()
    if (!l || /^#{1,6}\s/.test(l)) continue
    const clean = maskDisplay(l.replace(/^\*\*[^*]+:\*\*\s*/, '').replace(/\*\*/g, '').replace(/^["']|["']$/g, '').trim())
    if (!clean) continue
    return clean.length > maxLen ? clean.slice(0, maxLen - 1).trim() + '…' : clean
  }
  return ''
}

// reality.md is the one panel whose job is "not the brief". If the file does
// not carry Working theory / Evidence / Differs from brief, do not scrape a
// first line that might be the inherited brief and label it truth.
function parseReality(md, maxLen) {
  const theory = (md.match(/\*\*Working theory:\*\*[^\S\r\n]*(.*)/i) || [])[1]
  const hasSchema = /\*\*(Working theory|Evidence|Differs from brief how):\*\*/i.test(md)
  const theoryText = maskDisplay((theory || '').trim())
  if (theoryText) {
    const line = theoryText.length > maxLen ? theoryText.slice(0, maxLen - 1).trim() + '…' : theoryText
    return { line, missing: '' }
  }
  if (hasSchema) return { line: '', missing: '' }
  const prose = firstLine(md, maxLen)
  if (prose) {
    return {
      line: '',
      missing: 'UNREADABLE - reality.md does not match the schema. Use **Working theory:** / **Evidence:** / **Differs from brief how:** from templates/.fde/reality.md. Not showing the brief as truth.',
    }
  }
  return { line: '', missing: '' }
}

// Same columns as templates/.fde/delivery.md - a row without them above it is
// read as the header line, so the value it carries disappears.
const VALUE_LEDGER_HEADER = '| Date | Slice | Bucket | Promised | Measured | Accepted by | Evidence | Rollback |'
const VALUE_LEDGER_RULE = '|------|-------|--------|----------|----------|-------------|----------|----------|'

// A header and a legend are text, not value: a template copy of the ledger has
// zero rows, and must not shadow filled work above it (or receive a row).
function valueLedgerRowCount(body) {
  const t = parseMdTable(stripTemplateNoise(String(body || '')))
  if (!t) return 0
  return t.rows.filter(r => r.some(c => String(c || '').trim())).length
}

// byHeader: [[header, value], ...] writes each value under the column of that
// name in the ledger the row lands in, so a ledger with its own column order or
// an extra column (Acceptance status) keeps its shape.
// insertAfter: the replay key of a ledger row; the new row goes right after
// that row, not at the end, so a row kept as history never sorts last on a
// date tie and never becomes current.
// The key of one ledger line, read the way parseValueLedger reads it:
// comments and template notes removed, cells taken by column name.
function ledgerLineKey(headers, line) {
  const t = stripTemplateNoise(line).trim()
  if (!/^\|/.test(t) || isTableSep(t)) return ''
  const c = tableCells(t)
  if (!headers) return ledgerRowKey(c)
  const at = rx => { const i = colIndex(headers, rx); return i === -1 ? '' : (c[i] || '') }
  return ledgerRowKey([at(/^date$/i), at(/slice/i), at(/bucket/i), at(/promised/i), at(/measured/i), at(/accepted by/i), at(/evidence/i), at(/rollback/i)])
}
// A row the undated-notes rule kept as history carries this mark, so a later
// dated copy of the same row is not read as a replay of it.
const UNDATED_HISTORY_MARK = '<!-- fde:undated-history -->'
function undatedHistoryKeys(eng, mark = UNDATED_HISTORY_MARK) {
  // The mark is a comment: readClean drops it, so read the raw file.
  const raw = String(readEng(eng, 'delivery.md') || '')
  if (!raw.includes(mark)) return new Set()
  const first = parseValueLedger(eng, { decisions: false }).rows[0]
  const headers = first ? first.cells.map(c => c[0]) : null
  return new Set(raw.split('\n').filter(l => l.includes(mark)).map(l => ledgerLineKey(headers, l)).filter(Boolean))
}
// Rows fde log delivery wrote without --date: their Date cell is the log day,
// not a measurement date. Their keys are kept in a side file, so the row text
// stays as the engineer reads it. The side file lives in the memory git
// directory, so it is never a dirty record file.
const LOGGED_ROWS_FILE = 'fde-ledger-logged'
const loggedRowsPath = eng => fs.existsSync(path.join(eng, '.git')) ? path.join(eng, '.git', LOGGED_ROWS_FILE) : path.join(eng, `.${LOGGED_ROWS_FILE}`)
function loggedRowKeys(eng) {
  let text = ''
  try { text = fs.readFileSync(loggedRowsPath(eng), 'utf8') } catch (_) { text = '' }
  return new Set(text.split('\n').filter(Boolean))
}
// Rows whose Date cell is not an explicit measurement date: the log day of a
// row logged without --date, and the placement date of a row the undated
// rule kept as history (it borrows the current row's date only to sort).
function inexplicitRowKeys(eng) {
  return new Set([...loggedRowKeys(eng), ...undatedHistoryKeys(eng)])
}
// The explicit measurement date for row r: from the first row of its slice
// that records the same measured value and is not an acceptance or a
// withdrawal. '' when no explicit date is stated.
function rowMeasuredAt(rows, r, loggedKeys) {
  const key = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()
  const isAcceptance = x => Boolean(require('./lib/value-ledger').acceptanceName(x.accepted)) || /withdrawal/i.test(x.acceptanceIssue || '')
  const m = rows.find(x => key(x.slice) === key(r.slice) && key(x.measured) === key(r.measured) && !isAcceptance(x))
  if (m) return explicitMeasurementDate(m.measured, m.evidence, explicitRowDate(m, loggedKeys))
  // The row is its own measurement: its Measured cell, else its Evidence
  // cell without the acceptance source.
  return explicitMeasurementDate(r.measured, '', '')
}
// The explicit date of a stored row, or '' for a row dated by the log day or undated.
function explicitRowDate(r, loggedKeys) {
  const d = (String(r.date || '').match(/\d{4}-\d{2}-\d{2}/) || [''])[0]
  if (!d) return ''
  return loggedKeys.has(ledgerRowKey([r.date, r.slice, r.bucket, r.promised, r.measured, r.accepted, r.evidence, r.rollback])) ? '' : d
}
// The Acceptance status a written row carries, for a ledger with that column:
// accepted only when the row has a measurement, a named signer and a source;
// pending when one is missing; blank (unclear) for a withdrawal.
function ledgerStatusFor(cells) {
  const row = { measured: String(cells[3] || ''), accepted: String(cells[4] || ''), evidence: String(cells[5] || '') }
  const state = valueState(row)
  if (state === 'accepted') return 'accepted'
  if (state === 'unmeasured' || !require('./lib/value-ledger').acceptanceName(row.accepted) || !evidenceSource(row.evidence)) return 'pending'
  return ''
}

function appendValueLedgerRow(eng, cells, { skipCommit = false, date: rowDate = '', byHeader = null, insertAfter = '', insertBefore = '', historyMark = false } = {}) {
  ensureMemoryGit(eng)
  const p = path.join(eng, 'delivery.md')
  const deliverySnaps = debriefTransactionActive ? null : snapshotFiles(eng, ['delivery.md'])
  let row, duplicate = false, notPlaced = false
  withFileLock(p, () => {
    let md = readEng(eng, 'delivery.md')
    if (!md) md = '# Delivery log\n\n## Value ledger\n\n'
    const date = rowDate || new Date().toISOString().slice(0, 10)
    const cols = []
    for (let i = 0; i < 7; i++) cols.push((cells[i] || '').replace(/\|/g, '\\|').trim() || ' ')
    row = `| ${date} | ${cols.join(' | ')} |`
    // Write into the same section the readers take: the last filled ## Value ledger.
    // A row appended to the empty template heading above a filled one is a row no
    // gate can see.
    const lines = md.split('\n')
    const sections = []
    let cur = null
    for (let i = 0; i < lines.length; i++) {
      if (/^##\s+Value ledger\b/i.test(lines[i])) {
        cur = { heading: i, lastTable: -1, filled: false, body: [] }
        sections.push(cur)
        continue
      }
      if (!cur) continue
      if (/^##\s+/.test(lines[i])) { cur = null; continue }
      cur.body.push(lines[i])
      if (lines[i].trim()) cur.filled = true
      if (/^\|/.test(lines[i].trim())) cur.lastTable = i
    }
    // Same choice parseValueLedger makes: the last section carrying rows, else the
    // last with a body. A row written anywhere else is a row no gate can see.
    const withRows = [...sections].reverse().find(s => valueLedgerRowCount(s.body.join('\n')))
    const target = withRows || [...sections].reverse().find(s => s.filled) || sections[sections.length - 1]
    const headers = target && target.lastTable !== -1 && (parseMdTable(stripTemplateNoise(target.body.join('\n'))) || {}).headers
    const render = vals => `| ${vals.map(v => String(v || '').replace(/\|/g, '\\|').trim() || ' ').join(' | ')} |`
    if (headers && byHeader) {
      const key = h => String(h || '').trim().toLowerCase()
      const values = new Map(byHeader.map(([h, v]) => [key(h), v]))
      row = render(headers.map(h => values.get(key(h))))
    } else if (headers) {
      // Template-order cells land under the ledger's own column names, also in a
      // legacy ledger with no Date column. Template order is the fallback only
      // when no header names a ledger role.
      const roles = [/^date$/i, /slice/i, /bucket/i, /promised/i, /measured/i, /accepted by/i, /evidence/i, /rollback/i]
      const vals = [date, ...Array.from({ length: 7 }, (_, i) => String(cells[i] || '').trim())]
      const at = roles.map(rx => colIndex(headers, rx))
      // A value whose role has no column (a "What" column for Slice) takes the
      // next unnamed column, left to right, so nothing is dropped.
      const free = headers.map((_, c) => c).filter(c => !at.includes(c))
      // The row date is ours, not the FDE's: a ledger with no Date column drops it.
      const unplaced = vals.map((v, i) => (i > 0 && v && at[i] === -1 ? i : -1)).filter(i => i !== -1)
      if (at.some(i => i !== -1) && unplaced.length <= free.length) {
        const out = headers.map(() => '')
        at.forEach((c, i) => { if (c !== -1) out[c] = vals[i] })
        unplaced.forEach((i, k) => { out[free[k]] = vals[i] })
        // A ledger with an Acceptance status column: fill it, so an accepted
        // row is not written as unaccepted by a blank status.
        const statusAt = colIndex(headers, /^acceptance status$/i)
        if (statusAt !== -1 && !out[statusAt]) out[statusAt] = ledgerStatusFor(cells)
        row = render(out)
      }
    }
    if (historyMark) row = row.replace(/\s*\|\s*$/, ` ${UNDATED_HISTORY_MARK} |`)
    // A row equal to the current latest row for its slice and bucket is one
    // fact logged twice: write nothing. A return to an earlier result, after a
    // different row for that slice, is a new measurement and is written.
    const cellList = r => stripTemplateNoise(String(r)).trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\s+/g, ' ').toLowerCase())
    if (target) {
      const body = target.body.map(l => l.trim())
      const dataRows = body.filter((l, i) => /^\|/.test(l) && !isTableSep(l) && !isTableSep(body[i + 1] || '')).map(cellList)
      const at = rx => (headers ? colIndex(headers, rx) : -1)
      const si = headers ? at(/slice/i) : 1, bi = headers ? at(/bucket/i) : 2, di = headers ? at(/^date$/i) : 0
      const mine = cellList(row)
      const same = dataRows.filter(c => (si === -1 || c[si] === mine[si]) && (bi === -1 || c[bi] === mine[bi]))
      const dated = di !== -1 && same.every(c => isIsoDate(c[di] || ''))
      const latest = same.length ? (dated ? same.reduce((best, c) => (c[di] >= best[di] ? c : best)) : same[same.length - 1]) : null
      if (latest && latest.join('|') === mine.join('|')) { duplicate = true; return }
    }
    if (!target) {
      md = appendUnderSection(md, 'Value ledger', `${VALUE_LEDGER_HEADER}\n${VALUE_LEDGER_RULE}\n${row}`)
    } else if (target.lastTable !== -1) {
      let at = target.lastTable + 1
      if (insertAfter || insertBefore) {
        let before = -1
        for (let i = target.heading + 1; i <= target.lastTable; i++) {
          const k = ledgerLineKey(headers || null, lines[i])
          if (!k) continue
          if (insertAfter && k === insertAfter) at = i + 1
          if (insertBefore && before === -1 && k === insertBefore) before = i
        }
        // A row that must go before the current row and cannot find it is
        // not written: appended last, it would become current.
        if (insertBefore && before === -1) { notPlaced = true; return }
        if (before !== -1) at = before
      }
      lines.splice(at, 0, row)
      md = lines.join('\n')
    } else {
      // No table under the chosen heading: a lone row would be read as the header
      // line and the value would vanish. Lay the canonical table first.
      lines.splice(target.heading + 1, 0, '', VALUE_LEDGER_HEADER, VALUE_LEDGER_RULE, row)
      md = lines.join('\n')
    }
    atomicWriteFile(p, md.endsWith('\n') ? md : md + '\n')
  })
  if (duplicate) return { duplicate: true, row }
  if (notPlaced) return { duplicate: false, notPlaced: true, row }
  if (deliverySnaps) recordLastWrite(eng, 'delivery.md', deliverySnaps, row)
  if (!skipCommit) commitMemory(eng, 'log delivery', { files: ['delivery.md'] })
  return { duplicate: false, row }
}

function retireOpenRisks(eng, needle, { reason = '', owner = '' } = {}) {
  const n = String(needle || '').toLowerCase()
  if (!n) return { n: 0, blocked: 0 }
  const p = path.join(eng, 'risks.md')
  return withFileLock(p, () => {
    const md = readEng(eng, 'risks.md')
    if (!md) return { n: 0, blocked: 0 }
    const retired = []
    const kept = []
    let inRetired = false
    // Table rows with a Risk column count as open risks (extractRisks), so they
    // retire too: the row leaves the table and goes under Retired as a line.
    // A matching line that opens, closes or sits inside a comment or <private>
    // block is refused: moving it would break the block and expose its text.
    let inComment = false, depth = 0, table = null, blocked = 0
    for (const raw of md.split('\n')) {
      const t = raw.trim()
      const sealed = depth > 0 || inComment || hasPrivateTag(raw) || /<!--|-->/.test(raw)
      for (const m of raw.matchAll(PRIVATE_TAG)) depth = m[1] ? Math.max(0, depth - 1) : depth + 1
      if (inComment) { if (t.includes('-->')) inComment = false }
      else if (t.lastIndexOf('<!--') > t.lastIndexOf('-->')) inComment = true
      if (/^#{1,6}\s+Retired\b/i.test(t)) { inRetired = true; kept.push(raw); continue }
      if (!/^\|/.test(t)) table = null
      if (!inRetired && sealed) {
        const bare = t.replace(PRIVATE_TAG, '').replace(/<!--|-->/g, '').trim()
        if (/^[-*+|]/.test(bare) && bare.toLowerCase().includes(n)) blocked++
      }
      if (!inRetired && !sealed) {
        const m = t.match(/^-\s*\[(?:\d{4}-\d{2}-\d{2}|undated)\]\s*(?:\[@[^\]]+\]\s*)?(.*)$/)
        if (m && m[1].toLowerCase().includes(n)) {
          retired.push(t.replace(/^-\s*/, ''))
          continue
        }
        if (/^\|/.test(t) && !isTableSep(t)) {
          if (!table) {
            const headers = tableCells(t)
            table = { risk: colIndex(headers, /^risk$/i), status: colIndex(headers, /^status$/i) }
          } else if (table.risk !== -1) {
            const cs = tableCells(t)
            const risk = String(cs[table.risk] || '').trim()
            const closed = table.status !== -1 && /^(closed|resolved|retired)$/i.test(String(cs[table.status] || '').trim())
            if (risk && !closed && risk.toLowerCase().includes(n)) {
              // The whole row travels: risk first, then every other filled cell.
              // An open status no longer holds once the risk is retired.
              const stale = (c, i) => i === table.status && /^(?:open|active|in progress)$/i.test(String(c || '').trim())
              retired.push([risk, ...cs.filter((c, i) => i !== table.risk && String(c || '').trim() && !stale(c, i)).map(c => String(c).trim())].join(' | '))
              continue
            }
          }
        }
      }
      kept.push(raw)
    }
    if (blocked || !retired.length) return { n: 0, blocked }
    let out = kept.join('\n')
    if (!/^#{1,6}\s+Retired\b/im.test(out)) out = out.replace(/\n*$/, '\n\n## Retired\n')
    const stamp = new Date().toISOString().slice(0, 10)
    // Why it left the open list, and who holds it now, travel with the line.
    // A [source: ...] tag inside the reason or owner moves out to its own tag,
    // and any other bracket is dropped, so every tag closes.
    const sources = []
    const tagText = v => stripControlChars(v).replace(/\[source:[^\]]*\]/gi, m => { sources.push(m.replace(/\s+/g, ' ')); return ' ' }).replace(/[[\]\n]/g, ' ').replace(/\s+/g, ' ').trim()
    const why = [reason && `[reason: ${tagText(reason)}]`, owner && `[owner: ${tagText(owner)}]`, ...sources].filter(Boolean).join(' ')
    const block = retired.map(body => `- [${stamp}] (retired) ${body}${why ? ` ${why}` : ''}`).join('\n')
    out = appendUnderSection(out, 'Retired', block)
    atomicWriteFile(p, out.endsWith('\n') ? out : out + '\n')
    return { n: retired.length, blocked: 0 }
  })
}

// Engagement age from the .fde/ directory's own birth time - hidden (not
// fabricated as 0) on filesystems that do not report birthtime.
function daysElapsed(eng) {
  try {
    const b = fs.statSync(eng).birthtimeMs
    if (!b) return null
    return Math.max(0, Math.floor((Date.now() - b) / 86400000))
  } catch (_) { return null }
}

// Sector/overlay badge: only shown when trust-profile.md or context.md name an
// explicit overlay in so many words - never inferred from the business domain,
// so a fintech-sounding name with no stated overlay stays badge-less.
const OVERLAY_WORDS = [['fintech', 'fintech'], ['healthcare', 'healthcare'], ['government', 'gov compliance'], ['gov compliance', 'gov compliance']]
function detectOverlay(eng) {
  const text = (readClean(eng, 'trust-profile.md') + ' ' + readClean(eng, 'context.md')).toLowerCase()
  for (const [needle, label] of OVERLAY_WORDS) if (text.includes(needle)) return label
  return ''
}

// Generic "first pipe-table in this markdown" parser - structured rows, not
// HTML. Stops at the first non-table line once the table has started, so a
// prose section (e.g. risks.md's "## Retired") after the table is never
// swept in as rows.
// Split on unescaped pipes only, then unescape: a ledger full of "40% \| p95"
// otherwise shifts every later cell and the table reads as a different table.
const tableCells = r => r.replace(/^\s*\|/, '').replace(/(?<!\\)\|\s*$/, '')
  .split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, '|').trim())
const isTableSep = r => r.includes('-') && /^\|?[\s:|-]+\|?$/.test(r.trim())
function parseMdTable(md) {
  const cells = tableCells
  const isSep = isTableSep
  let headers = null
  const rows = []
  for (const raw of md.split('\n')) {
    const t = raw.trim()
    // A redacted row is still a row: sealing one line must not truncate the
    // table and silently hide every row under it.
    if (t === PRIVATE_MARKER) continue
    if (!/^\|.*\|/.test(t)) { if (headers) break; continue }
    if (isSep(t)) continue
    const cs = cells(t)
    if (!headers) headers = cs
    else if (cs.some(c => c)) rows.push(cs)
  }
  return headers ? { headers, rows } : null
}
function colIndex(headers, rx) { return headers.findIndex(h => rx.test(h)) }
// Every pipe table in the file, in order. A redacted line inside a table stays
// part of that table, as in parseMdTable.
function parseMdTables(md) {
  const tables = []
  let block = []
  const flush = () => { if (block.length) { const t = parseMdTable(block.join('\n')); if (t) tables.push(t) } block = [] }
  for (const raw of String(md || '').split('\n')) {
    const t = raw.trim()
    if (/^\|.*\|/.test(t) || (block.length && t === PRIVATE_MARKER)) block.push(raw)
    else flush()
  }
  flush()
  return tables
}
// Line index → source for table rows whose table has a Source column. A row
// like `| Use X | Mara | kickoff 2026-12-10 |` under a Source header is as
// sourced as an inline [source: ...] tag; tbd / unknown / - stay a claim.
function tableRowSources(md) {
  const out = new Map()
  let headers = null
  String(md || '').split('\n').forEach((raw, i) => {
    const t = raw.trim()
    if (t === PRIVATE_MARKER) return
    if (!/^\|.*\|/.test(t)) { headers = null; return }
    if (isTableSep(t)) return
    if (!headers) { headers = tableCells(t); return }
    const at = colIndex(headers, /^sources?$/i)
    if (at === -1) return
    const ref = sourceReference(`[source: ${(tableCells(t)[at] || '').replace(/[\]\n]/g, ' ')}]`)
    if (ref && !/^<.*>$/.test(ref)) out.set(i, ref)
  })
  return out
}
// People rows from stakeholders.md. who-decides puts a decision-rights table
// above the people table, so the first table is not always the people table:
// read every table with a Name/Who column and a Role column, and fall back to
// tables with only a Name/Who column when no table has both.
// A decision-rights table ("Decision | Who decides | Status") names people too,
// but its rows are decisions: it is read by decisionRightsRows, never as people.
const RIGHTS_DECISION = /^decisions?\b/i
const RIGHTS_DECIDER = /who decides|decider|decided by|person or mechanism|accountable|^owner$/i
function stakeholderRows(md) {
  const tables = parseMdTables(md).filter(t => colIndex(t.headers, /name|who/i) !== -1 && colIndex(t.headers, RIGHTS_DECISION) === -1)
  const withRole = tables.filter(t => colIndex(t.headers, /^role$/i) !== -1)
  const rows = []
  for (const { headers, rows: body } of withRole.length ? withRole : tables) {
    const idx = { name: colIndex(headers, /name|who/i), role: colIndex(headers, /^role$/i), stance: colIndex(headers, /stance|signal/i), note: colIndex(headers, /notes?/i) }
    for (const cs of body) {
      const name = (cs[idx.name] || '').trim()
      if (!name) continue
      const cell = key => idx[key] === -1 ? '' : (cs[idx[key]] || '').trim()
      rows.push({ name, role: cell('role'), stance: cell('stance'), note: cell('note') })
    }
  }
  return rows
}
function decisionRightsRows(md) {
  const rows = []
  for (const t of parseMdTables(md)) {
    const idx = { decision: colIndex(t.headers, RIGHTS_DECISION), decider: colIndex(t.headers, RIGHTS_DECIDER), status: colIndex(t.headers, /status/i) }
    if (idx.decision === -1 || idx.decider === -1) continue
    for (const cs of t.rows) {
      const cell = key => idx[key] === -1 ? '' : (cs[idx[key]] || '').trim()
      if (cell('decision')) rows.push({ decision: cell('decision'), decider: cell('decider'), status: cell('status') })
    }
  }
  return rows
}

const {
  personFromSignalText,
  signalSubjectKey,
  signalFullKey,
  isSignalNameNoise,
  nextActionLine,
  computeSignals,
  resumeTriage,
  countOpenRisks,
  parsePhase,
} = createTrustApi({
  fs, path, readClean, readEng, parseMdTable, sectionBody, SIGNAL_LEDGER, memoryDirtyManual,
  stripTemplateNoise, stripLegendLines, extractRisks, maskDisplay,
})

// Stakeholders: columns are matched by header wording, not position - real
// files use "Name" or "Name / role", "Stance" or "Signal", with or without a
// separate Role column (see examples/garvey-payments vs examples/kesterman-
// freight). Per-person signal color: FIRST try a dated [signal:x] token from
// "## Signal history" whose bullet text mentions the person's name (latest
// date wins) - this is a best-effort text match, not a guaranteed link between
// a person and a bullet that happens to name them. No token match -> keyword
// heuristic on the stance/signal cell. No table at all -> empty, never
// fabricated.
function parseSignalHistoryEntries(eng) {
  // Format-agnostic on token position: CLI writes "[date] [signal:x] text";
  // debrief may put the token at the end. Author tags [@x] are stripped for matching.
  const md = readClean(eng, 'stakeholders.md')
  const histText = sectionBody(md, 'Signal history') + '\n' + readClean(eng, SIGNAL_LEDGER)
  const history = []
  histText.split('\n').forEach(l => {
    // An "[undated]" signal has date '': it never outranks a dated one.
    const dm = l.trim().match(/^-\s*\[(\d{4}-\d{2}-\d{2}|undated)\]\s*(.*)$/i)
    if (!dm) return
    const sm = dm[2].match(/\[signal:(red|amber|green|left)\]/i)
    if (!sm) return
    const text = dm[2]
      .replace(/\[signal:(red|amber|green|left)\]/i, '')
      .replace(/\[@[^\]]+\]/g, '')
      .trim()
    history.push({ date: /^undated$/i.test(dm[1]) ? '' : dm[1], signal: sm[1].toLowerCase(), text })
  })
  return history
}

function displayNameFromSignalText(text) {
  if ((preferences.privacy === 'reports' || !['dashboard', 'vault'].includes(process.argv[2])) && masking.mask(text) !== text) return 'Contact (identifier masked)'
  const person = personFromSignalText(text)
  if (person) return person
  const t = String(text).trim()
  const words = t.split(/\s+/).filter(w => {
    const bare = w.replace(/[^A-Za-z0-9.-]/g, '')
    return bare.length >= 2 && !isSignalNameNoise(bare) && !/^(dr|mr|mrs|ms)\.?$/i.test(bare)
  })
  if (!words.length) return ''
  const proper = words.find(w => /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?$/.test(w) || /^[A-Z]{2,}$/.test(w))
  if (proper && !isSignalNameNoise(proper)) return proper.replace(/[^A-Za-z0-9. -]/g, '')
  return words.slice(0, 2).join(' ').replace(/[^A-Za-z0-9. -]/g, '')
}

// Stakeholders for prep/dashboard: table rows PLUS people who only appear in
// Signal history / .signal-ledger (the common log-shaped path after debrief).
function extractStakeholders(eng) {
  const md = readClean(eng, 'stakeholders.md')
  const history = parseSignalHistoryEntries(eng)
  const byKey = new Map()

  for (const { name, role, stance, note } of stakeholderRows(md)) {
    const nameKey = signalSubjectKey(name)
    let signal = null, matchedDate = null
    if (nameKey) {
      for (const h of history) {
        if (signalSubjectKey(h.text) === nameKey && (!matchedDate || h.date >= matchedDate)) {
          signal = h.signal; matchedDate = h.date
        }
      }
    }
    if (!signal) {
      const s = stance.toLowerCase()
      signal = /champion|steady|\bgreen\b/.test(s) ? 'green'
        : /resistant|hostile|blocker|\bred\b/.test(s) ? 'red'
        : s.trim() === 'left' ? 'left'
        : 'amber'
    }
    byKey.set(nameKey, { name, role, note, signal, source: 'table' })
  }

  // Latest signal per subject; fill gaps when the FDE never filled the table.
  const latest = new Map()
  for (const h of history) {
    const key = signalSubjectKey(h.text)
    const prev = latest.get(key)
    if (!prev || h.date >= prev.date) latest.set(key, h)
  }
  for (const [key, h] of latest) {
    if (byKey.has(key)) {
      const cur = byKey.get(key)
      byKey.set(key, { ...cur, signal: h.signal, note: cur.note || clipLine(maskDisplay(h.text), 80) })
    } else {
      const name = displayNameFromSignalText(h.text)
      if (!name || isSignalNameNoise(name)) continue
      byKey.set(key, {
        name,
        role: '',
        note: clipLine(maskDisplay(h.text), 80),
        signal: h.signal,
        source: 'signal',
      })
    }
  }
  return [...byKey.values()]
}

// Risks: table rows AND dated CLI/debrief bullets. Empty template cells ignored.
function extractRisks(eng) {
  const md = stripTemplateNoise(readClean(eng, 'risks.md'))
  const body = md.split(/^#{1,6}\s+Retired\b/im)[0] || md
  const HIGH = /critical|blocker|exposure|breach|urgent|at risk|at stake|\brace\b|rollback|no test/i
  const STATED_HIGH = /^[[(*]*high(?:\s+risk)?[\])*]*\s*:/i
  const out = []
  const seen = new Set()
  const push = (text) => {
    const t = String(text || '').trim()
    if (!t || /^(?:\[[xX]\]\s|(?:closed|resolved|retired)\s*:)/i.test(t) || seen.has(t.toLowerCase())) return
    seen.add(t.toLowerCase())
    out.push({ text: t, severity: HIGH.test(t) || STATED_HIGH.test(t) ? 'high' : 'med' })
  }
  const table = parseMdTable(body)
  if (table) {
    const riskIdx = colIndex(table.headers, /^risk$/i)
    if (riskIdx !== -1) {
      const statusIdx = colIndex(table.headers, /^status$/i)
      for (const cs of table.rows) {
        if (statusIdx !== -1 && /^(closed|resolved|retired)$/i.test((cs[statusIdx] || '').trim())) continue
        push(cs[riskIdx])
      }
    }
  }
  for (const raw of body.split('\n')) {
    const t = raw.trim()
    const m = t.match(/^-\s*\[(?:\d{4}-\d{2}-\d{2}|undated)\]\s*(?:\[@[^\]]+\]\s*)?(.*)$/)
    if (m) push(m[1])
    else {
      // Inherited Markdown may predate the dated CLI format. Keep its open
      // bullets visible; absence of a date does not mean absence of a risk.
      const bullet = t.match(/^[-*+]\s+(.*)$/)
      if (bullet && !/^\[[xX]\]\s/.test(bullet[1])) push(bullet[1].replace(/^\[ \]\s*/, ''))
    }
  }
  return out
}

// Open risks as a reader needs them: the text, who owns it, since when.
function openRiskLines(eng) {
  const facts = riskAge.riskFacts(readClean(eng, 'risks.md'))
  return extractRisks(eng).map(r => {
    if (/^\(private - redacted\)$/.test(r.text.trim())) return r.text
    const { owner, since } = facts(r.text)
    const tail = [owner && `owner: ${owner}`, since && `open since ${since}`].filter(Boolean).join('; ')
    return r.text + (tail ? ` (${tail})` : '')
  })
}

// Best-effort scan for "before -> after" metric callouts in delivery/decisions
// prose (e.g. "94.1% row parity day one -> 98.8% by ..."). Only kept when both
// sides look like real numbers/percentages, deduped by value pair, capped at
// 4; nothing reliable found -> the widget stays empty, never an invented number.
function extractStats(eng) {
  const text = maskDisplay(readClean(eng, 'delivery.md') + '\n' + readClean(eng, 'decisions.md'))
  const patterns = [
    /(\d+(?:\.\d+)?%)[^\n%]{0,40}?(?:→|->)[^\n%]{0,20}?(\d+(?:\.\d+)?%)/g, // "X% ... -> Y%"
    /(\d+(?:\.\d+)?%)\s+to\s+(\d+(?:\.\d+)?%)/gi,                               // "X% to Y%"
    /from\s+([\d.]+\s?[a-zA-Z]{0,6}%?)\s+to\s+([\d.]+\s?[a-zA-Z]{0,6}%?)/gi,     // "from X to Y" / "reduced from X to Y"
  ]
  const seen = new Set(); const stats = []
  for (const rx of patterns) {
    let m
    while ((m = rx.exec(text))) {
      const from = m[1].trim(), to = m[2].trim()
      if (!from || !to || from === to) continue
      const key = from + '→' + to
      if (seen.has(key)) continue
      seen.add(key)
      const pre = maskDisplay(text.slice(0, m.index)).slice(-40)
      const label = pre.split(/\s+/).filter(Boolean).slice(-3).join(' ').replace(/^[,:;.\-]+|[,:;.\-]+$/g, '') || 'metric'
      stats.push({ label, from, to })
    }
  }
  return stats.slice(0, 4)
}

// Unified dated log: merges (a) plain "- [date] text" bullets - the exact
// shape `fde log`/`fde debrief` write mechanically, so this MUST be supported
// - found in decisions.md, delivery.md, risks.md's "## Retired" section and
// stakeholders.md's "## Signal history" section; with (b) the human-authored
// "### [date] title" / "## date - title" decision headers seen in real
// decisions.md files. Sorted newest first, capped for the panel.
function extractLog(eng) {
  const FLAT = /^-\s*\[(\d{4}-\d{2}-\d{2})\]\s*(.+)$/
  const entries = []
  const push = (date, text, kind) => {
    const sig = (text.match(/\[signal:(red|amber|green|left)\]/i) || [])[1] || ''
    text = text.replace(/\[signal:(red|amber|green|left)\]\s*/i, '').trim()
    if (date && text) entries.push({ date, text, kind, sig: sig.toLowerCase() })
  }

  readClean(eng, 'decisions.md').split('\n').forEach(l => {
    const t = l.trim()
    const fm = t.match(FLAT); if (fm) { push(fm[1], fm[2], 'decision'); return }
    const bm = t.match(/^#{2,3}\s*\[(\d{4}-\d{2}-\d{2})\]\s*(.+)$/); if (bm) { push(bm[1], bm[2], 'decision'); return }
    const dm = t.match(/^#{2,3}\s*(\d{4}-\d{2}-\d{2})\s*-\s*(.+)$/); if (dm) push(dm[1], dm[2], 'decision')
  })
  readClean(eng, 'delivery.md').split('\n').forEach(l => {
    const m = l.trim().match(FLAT); if (m) push(m[1], m[2], 'receipt')
  })
  sectionBody(readClean(eng, 'risks.md'), 'Retired').split('\n').forEach(l => {
    const m = l.trim().match(FLAT); if (m) push(m[1], m[2], 'receipt')
  })
  const signalLog = sectionBody(readClean(eng, 'stakeholders.md'), 'Signal history') + '\n' + readClean(eng, SIGNAL_LEDGER)
  signalLog.split('\n').forEach(l => {
    const m = l.trim().match(FLAT); if (m) push(m[1], m[2], 'note')
  })

  entries.sort((a, b) => b.date.localeCompare(a.date))
  // `fde log contact` records one entry in two places (stakeholders.md "Signal
  // history" and .signal-ledger); the timeline reads both, so collapse identical
  // rows or the same note renders twice and looks like a double write.
  const seen = new Set()
  return entries.filter(e => {
    // The signal is part of the event: the same note logged amber then red on
    // one day is an escalation, not a duplicate.
    const key = `${e.kind}|${e.date}|${e.sig}|${e.text}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0, 15)
}

// ---------- commands ----------

function cmdScan() {
  const cwd = process.cwd()
  const isGit = !!sh('git rev-parse --git-dir')
  const out = []
  out.push('FDE RECON - ' + path.basename(cwd))
  out.push('local only · git + file reads · no AI, no network - nothing leaves this machine')
  out.push('='.repeat(60))

  // stack + age
  const candidates = walk(cwd, CONF_EXT.concat(['.md']), 5001)
  const files = candidates.slice(0, 5000)
  out.push(`COVERAGE  ${files.length} supported files selected${candidates.length > 5000 ? ' - 5,000-file limit reached; scan is partial' : ''}`)
  out.push('  Hidden/generated directories, files over 1 MiB and unsupported formats are not inspected.')
  out.push('  Findings are capped per section. Absence of findings does not establish test coverage or production readiness.')
  const extCount = {}
  for (const f of files) { const e = path.extname(f); extCount[e] = (extCount[e] || 0) + 1 }
  const langs = Object.entries(extCount).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([e, n]) => `${e}:${n}`).join(' ')
  const birth = isGit ? sh('git log --reverse --format=%ad --date=short').split('\n')[0] : 'n/a'
  const last = isGit ? sh('git log -1 --format=%ad --date=short') : 'n/a'
  out.push(`STACK  ${langs || 'no code files found'}   first commit: ${birth || '(no commits)'}   last: ${last || '(no commits)'}`)

  // churn × tests = the load-bearing walls
  out.push('\nHOTSPOTS (churn 90d × test coverage) - handle with care:')
  let firstUntested = ''
  if (isGit) {
    const churn = sh("git log --since='90 days ago' --name-only --pretty=format:") || ''
    const counts = {}
    churn.split('\n').filter(Boolean).forEach(f => { counts[f] = (counts[f] || 0) + 1 })
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8)
    const testFiles = files.filter(f => isTestCodeFile(f, cwd))
    if (top.length === 0) out.push('  (no commits in the last 90 days)')
    for (const [f, n] of top) {
      const base = path.basename(f).replace(/\.[^.]+$/, '')
      const tested = testFiles.some(t => t.includes(base))
      if (!tested && !firstUntested) firstUntested = f
      out.push(`  ${String(n).padStart(3)} commits/90d  ${f}  ${tested ? '' : '⚠ NO TEST NEIGHBOR'}`)
    }
  } else out.push('  (not a git repo - churn unavailable)')

  // temporary archaeology
  out.push('\n"TEMPORARY" ARCHAEOLOGY (permanent code with an excuse):')
  const codeFiles = files.filter(f => CODE_EXT.includes(path.extname(f)))
  const tmp = grepFiles(codeFiles, /HACK|FIXME|XXX|temporar|for now|remove this|remove after|workaround/i, 15)
  tmp.length ? tmp.forEach(h => out.push(`  ${h.file}:${h.line}  ${h.text}`)) : out.push('  none found')

  // AI components - they fail silently
  out.push('\nAI COMPONENTS (no exception fires when these drift):')
  // NOTE: bare "inference" is banned from this regex - TypeScript codebases are
  // full of "type inference" comments and the false positives poison the day-1
  // questions. Model inference only, in explicit forms.
  const ai = grepFiles(codeFiles, AI_CODE_RE, 10)
  ai.length ? ai.forEach(h => out.push(`  ${h.file}:${h.line}  ${h.text}`)) : out.push('  none found')
  // The eval gate reads the record, not the repo. A finding here that never
  // reaches .fde/ leaves ship/close green with no eval - so say the next move.
  if (ai.length) {
    out.push('  → the ship gate reads the record, not this scan. Put it there:')
    out.push(`    fde log decision "AI in scope: ${shellSafeWord(path.basename(ai[0].file))} calls a model - eval receipt required before ship"`)
  }

  // secrets (redacted)
  out.push('\nPOSSIBLE HARDCODED SECRETS (values redacted):')
  const confFiles = files.filter(f => CONF_EXT.includes(path.extname(f)) || path.basename(f) === '.env')
  const sec = grepFiles(confFiles, /(api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"]{8,}/i, 10)
    .filter(h => !/example|template|test|sample|placeholder/i.test(h.file + h.text))
  sec.length
    ? sec.forEach(h => out.push(`  ${h.file}:${h.line}  ${h.text.replace(/(['"])[^'"]+(['"])/, '$1REDACTED$2')}`))
    : out.push('  none found')
  out.push('  (grep-grade check - run gitleaks or trufflehog for real secret coverage)')

  // previous attempts - the political archaeology
  out.push('\nPREVIOUS ATTEMPTS (ask who ran these, and what happened):')
  const reverts = isGit ? sh("git log --oneline -i --grep=revert --grep=rollback") : ''
  const readmeHits = grepFiles(files.filter(f => /readme/i.test(f)), /revert|rewrite|attempted|abandoned|deprecated/i, 5)
  if (reverts) reverts.split('\n').slice(0, 5).forEach(l => out.push('  git: ' + l))
  readmeHits.forEach(h => out.push(`  ${h.file}:${h.line}  ${h.text}`))
  if (!reverts && readmeHits.length === 0) out.push('  none visible')

  // test landscape
  const testCount = codeFiles.filter(f => isTestCodeFile(f, cwd)).length
  out.push(`\nTEST LANDSCAPE  ${testCount} test file(s) across ${codeFiles.length} code files`)

  // day-1 questions - each one earned by a finding above, skipped when empty
  out.push('\nASK ON DAY 1:')
  const asks = []
  if (reverts || readmeHits.length) asks.push('Who ran the previous attempt(s), and what happened to them?')
  if (firstUntested) asks.push(`What breaks when ${firstUntested} changes, and who owns it?`)
  if (ai.length) asks.push(`How would anyone notice if ${ai[0].file}'s model output drifted?`)
  if (sec.length) asks.push('What is the secret-rotation story?')
  if (tmp.length) asks.push("Which of these 'temporary' fixes are now load-bearing contracts?")
  asks.length
    ? asks.slice(0, 5).forEach((q, i) => out.push(`  ${i + 1}. ${q}`))
    : out.push(codeFiles.length ? '  No additional questions from these heuristics; inspect the untested paths with the team.' : '  No supported code files inspected; identify the application files before relying on this scan.')

  out.push('\n' + '-'.repeat(60))
  out.push("Facts only - interpretation is the FDE's (or @fde's) job.")
  console.log(out.join('\n'))
}

function cmdResume(args) {
  let maxBytes
  try { ({ args, maxBytes } = contextBudget(args)) } catch (e) { console.error(e.message); process.exit(2) }

  const initIdx = args.indexOf('--init')
  if (initIdx !== -1) {
    const name = args[initIdx + 1]
    if (!name) { console.error(`usage: ${FDE} resume --init <engagement-name>`); process.exit(1) }
    const tpl = templatesDir()
    if (!tpl) { console.error('templates not found - run from the fdeops clone or reinstall'); process.exit(1) }
    const slug = slugify(name)
    const engRoot = path.join(ENGAGEMENTS_ROOT, slug)
    const fdeDir = path.join(engRoot, '.fde')
    const existed = fs.existsSync(fdeDir)

    // Optional stubs (AI eval pack, …) stay in templates/ for copy-on-use - not day-1 scaffold.
    const SKIP_INIT_TEMPLATES = new Set(['evals.md'])
    const fillTemplates = (destFde) => {
      for (const f of fs.readdirSync(tpl)) {
        if (SKIP_INIT_TEMPLATES.has(f)) continue
        const src = path.join(tpl, f); const dst = path.join(destFde, f)
        if (fs.statSync(src).isDirectory()) fs.mkdirSync(dst, { recursive: true })
        else if (!fs.existsSync(dst)) fs.copyFileSync(src, dst)
      }
      fs.mkdirSync(path.join(destFde, 'retrospectives'), { recursive: true })
    }

    try {
      const installPaths = require('./lib/install-paths')
      installPaths.checkTree(tpl, fdeDir)
      if (!existed) {
        // Stage only the fieldbook. A pre-existing client folder can contain
        // contracts or source files that initialization must never remove.
        installPaths.mkdir(engRoot)
        const stagingRoot = fs.mkdtempSync(path.join(ENGAGEMENTS_ROOT, `.init-${slug}-`))
        const stagingFde = path.join(stagingRoot, '.fde')
        try {
          fs.mkdirSync(stagingFde)
          fillTemplates(stagingFde)
          fs.renameSync(stagingFde, fdeDir)
        } finally {
          rmTreeQuiet(stagingRoot)
        }
      } else {
        // Re-init only fills missing templates; existing records are preserved.
        fillTemplates(fdeDir)
      }
    } catch (e) {
      failFs(e, 'init engagement', fdeDir)
    }

    // bind THIS workspace to the engagement (zero ceremony next time).
    // A workspace binds to exactly ONE engagement: rebinding REPLACES the old
    // line - resolution is first-match-wins, so appending a second line would
    // leave the stale binding winning and silently write to the wrong client.
    const cwd = process.cwd()
    let prev
    let bindErr = null
    // soft: an unwritable registry must not process.exit() from inside the lock -
    // that skipped the finally and left a stale .registry.lock behind.
    try {
      withFileLock(REGISTRY, () => {
        const registry = readRegistry()
        prev = registry.find(r => r.workspace === cwd)
        const kept = registry.filter(r => r.workspace !== cwd).map(r => `${r.workspace} ${r.slug}`)
        kept.push(`${cwd} ${slug}`)
        atomicWriteFile(REGISTRY, kept.join('\n') + '\n', { soft: true })
      }, { soft: true })
    } catch (e) { bindErr = e }
    if (bindErr || !readRegistry().some(r => r.workspace === cwd && r.slug === slug)) {
      // Silently unbound is the worst outcome: the memory exists, every later
      // command says NO ENGAGEMENT, and nothing said why.
      console.log(`ENGAGEMENT READY: ${fdeDir}`)
      process.stderr.write(
        `could not bind this workspace - ${REGISTRY} is not writable${bindErr ? ` (${bindErr.code || bindErr.message})` : ''}.\n` +
        `  fix the file (it must be a regular file), or work with: export FDEOPS_ENGAGEMENT=${fdeDir}\n`
      )
      process.exit(1)
    }
    console.log(`ENGAGEMENT READY: ${fdeDir}\nbound to workspace: ${cwd}`)
    if (prev && prev.slug !== slug) console.log(`rebound: this workspace previously wrote to "${prev.slug}" - that memory is untouched; sessions here now write to "${slug}"`)
    // NDA surface: engagement notes must not silently leave the machine via file sync
    const syncHit = /icloud|mobile documents|dropbox|onedrive|google drive|box sync/i.exec(ENGAGEMENTS_ROOT)
    if (syncHit) console.log(`⚠ engagements root is inside a synced folder ("${syncHit[0]}") - client notes will leave this machine via sync. See PRIVACY.md.`)
    // Tamper-evident fieldbook: version .fde/ with git (local only, no remote).
    if (ensureMemoryGit(fdeDir)) {
      const owner = readOwner(fdeDir)
      const head = memoryHead(fdeDir)
      console.log(`memory git: ${head || 'ready'}${owner ? `  owner: ${owner.email}` : ''}`)
    }
    if (FDE !== 'fde') console.log(`where a hint says fde, type ${FDE} (or run once: npm i -g fdeops)`)
    if (!setupStore.read()) {
      if (process.stdin.isTTY && process.stdout.isTTY) return setup.command(setupStore, [])
      console.log(`Make FDEOps fit your day: run ${FDE} setup once for three short choices. Agents: ask these after binding; do not guess the answers.`)
    }
    return
  }
  if (args[0] === '--bind') {
    // inspection: what does THIS workspace resolve to, and why
    const cwd = process.cwd()
    const reg = readRegistry().find(r => r.workspace === cwd)
    const eng = resolveEngagement()
    console.log(`workspace: ${cwd}`)
    console.log(`registry:  ${reg ? `${reg.slug} (${path.join(ENGAGEMENTS_ROOT, reg.slug, '.fde')})` : '(not bound)'}`)
    console.log(`resolves:  ${eng || `(nothing - run: ${FDE} resume --init <client>)`}`)
    return
  }
  const eng = resolveEngagement()
  if (!eng) {
    const list = fs.existsSync(ENGAGEMENTS_ROOT)
      ? fs.readdirSync(ENGAGEMENTS_ROOT).sort()
        .filter(d => !d.startsWith('.') && fs.existsSync(path.join(ENGAGEMENTS_ROOT, d, '.fde')))
        .join(', ') || '(none yet)'
      : '(none yet)'
    console.log(`NO ENGAGEMENT for this workspace.\nexisting: ${list}\nAsk the human the client name (one question), then run: ${FDE} resume --init <client-name>\nDo not tell them to type that command.`)
    process.exit(2)
  }
  const intro = [resumeTriage(eng), firstActionLine(eng), pendingSummary(readClean(eng, 'context.md')), ...agingRiskLines(eng), ...hygieneTriageLines(eng), ...recordDigest(eng)].join('\n')
  const ctx = readClean(eng, 'context.md')
  const savedWork = context.implementationCheckpoint(ctx)
  const checkpoint = stripTemplateNoise(savedWork.checkpoint).trim()
  if (args.includes('--full')) {
    console.log(`${intro}\n\nENGAGEMENT: ${eng}\n\n${ctx || '(no context.md yet)'}`)
    return
  }
  // Bound the complete command output, not only context.md's line count.
  // Separate allocations keep a long history from crowding out current goals.
  const policy = readClean(eng, 'trust-profile.md')
  const success = readClean(eng, 'success.md')
  const risks = readClean(eng, 'risks.md')
  process.stdout.write(maskedSections([
    policy ? `CLIENT POLICY - trust-profile.md\n${policy}` : '',
    preferences.work ? `WORKING PREFERENCES: ${preferences.work}. Starting help: ${preferences.start}.\n${setup.nextStep(preferences)}\nThis is a starting preference, not a client fact; current instructions and engagement state take precedence.` : '',
    checkpoint ? `SAVED IMPLEMENTATION CHECKPOINT - context.md\nRecheck the referenced task record and working tree before acting; this is not fresh verification.\n${checkpoint}` : '',
    intro,
    success ? `CURRENT GOALS & ACCEPTANCE - success.md\n${success}` : '',
    risks ? `OPEN RISKS - risks.md\n${openRiskLines(eng).join('\n') || '(none recorded)'}` : '',
    `VALUE LEDGER - delivery.md\n${markSupersededRows(parseValueLedger(eng).rows).map(r => formatValueLedgerLine(r) + '; source: ' + (r.evidence || '(missing)')).join('\n') || '(none recorded)'}`,
    `WORKING CONTEXT - context.md\n${ctx ? resumeView(savedWork.remaining) : '(no context.md yet)'}`,
  ], maxBytes, `ENGAGEMENT: ${eng}`))
}

// Token discipline: context.md grows every session (the session-stop hook
// appends a snapshot). Loading the whole file on every resume costs more tokens
// each day for less marginal signal. This returns a bounded view - the curated
// head (state / next action) plus the most recent activity - and hides the
// middle of the log behind `fde resume --full`. Pure code, zero model tokens.
// The session-start hook consumes this same view through fde resume.
function resumeView(md) {
  const lines = md.split('\n')
  // A file ending in "\n" yields a trailing "" here; drop it so the line count
  // counts content lines rather than the terminal newline.
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  if (lines.length <= 160) return md
  // Anchor on the "## Session end" heading, NOT the "<!-- fdeops auto-capture -->"
  // comment: this text is read via readClean (stripPrivate strips HTML comments),
  // so the comment is gone by the time we get here. The heading is written on the
  // very next line by cmdCapture and the session-stop hook and survives redaction.
  // Bound after sanitation so removed comments cannot shift the anchor.
  let headEnd = lines.findIndex(l => /^##\s+Session end\b/.test(l.trim()))
  if (headEnd === -1) headEnd = 120
  headEnd = Math.min(headEnd, 120)
  const tailStart = Math.max(headEnd, lines.length - 40)
  const hidden = tailStart - headEnd
  if (hidden <= 0) return md
  const head = lines.slice(0, headEnd).join('\n').replace(/\s+$/, '')
  const tail = lines.slice(tailStart).join('\n').trim()
  return `${head}\n\n_(\u2026 ${hidden} lines of earlier session log hidden \u2014 \`fde resume --full\` or open context.md for the full history)_\n\n${tail}`
}

function cmdLogUndo({ skip = false } = {}) {
  const eng = resolveEngagement({ forWrite: true })
  if (!eng) { console.error(`no engagement - run: ${FDE} resume --init <name>`); process.exit(2) }
  const metaPath = path.join(eng, LAST_WRITE)
  let meta, rest = []
  try {
    withFileLock(metaPath, () => {
      const stack = readUndoStack(eng)
      meta = stack.pop()
      if (!meta) throw new Error('nothing to undo - no prior fde log/debrief write recorded')
      rest = stack
      // Undo takes back only the latest change. A barrier (a write undo does not
      // cover), or a memory commit made after this record, stops it.
      if (!skip) {
        const head = memoryHead(eng)
        const latest = meta.barrier ? meta.label
          : (meta.head && head && head !== meta.head ? (gitLogHash(eng, [], '%s') || 'a later memory commit') : '')
        if (latest) throw new Error(`the latest change (${latest}) cannot be undone with fde log --undo; nothing changed`)
      }
      if (meta.debrief && !meta.files) { meta.files = meta.debrief; meta.label = 'debrief' }
      if (skip) { writeUndoStack(eng, rest); return }
      if (meta.phase && typeof meta.phase === 'object') {
        const target = path.join(eng, 'context.md')
        withFileLock(target, () => {
          const md = readEng(eng, 'context.md')
          const now = (md.match(/\*\*Phase:\*\*\s*.*/i) || [])[0]
          if (!now || now.trim() !== String(meta.phase.to).trim()) throw new Error('cannot undo the phase change - the Phase line in context.md changed after it. Run fde log --undo --skip to move past it.')
          const after = meta.phase.from
            ? md.replace(/\*\*Phase:\*\*\s*.*/i, () => meta.phase.from)
            : md.replace(/\n*\*\*Phase:\*\*\s*.*\n?/i, '\n')
          atomicWriteFile(target, after, { soft: true })
        }, { soft: true })
        meta.files = { 'context.md': {} }
        writeUndoStack(eng, rest)
        return
      }
      if (meta.files && typeof meta.files === 'object') {
        const entries = Object.entries(meta.files)
        if (!entries.length || entries.some(([file]) => !DEBRIEF_UNDO_FILES.includes(file) && !RECEIPT_UNDO_FILES.includes(file))) throw new Error('corrupt .last-write - cannot undo')
        // Check and restore under every file's lock, so no write lands between them.
        const lockAll = (i, fn) => i >= entries.length ? fn()
          : withFileLock(path.join(eng, entries[i][0]), () => lockAll(i + 1, fn), { soft: true })
        const restored = lockAll(0, () => {
          const changed = entries.filter(([file, rec]) => {
            const target = path.join(eng, file)
            const now = fs.existsSync(target) ? fs.readFileSync(target) : null
            const hash = now ? crypto.createHash('sha256').update(now).digest('hex') : null
            return hash !== rec.after
          }).map(([file]) => file)
          if (changed.length) return changed
          for (const [file, rec] of entries) {
            const target = path.join(eng, file)
            if (rec.before === null) { try { fs.unlinkSync(target) } catch (_) {} }
            else atomicWriteFile(target, Buffer.from(rec.before, 'base64'), { mode: rec.mode || undefined, soft: true })
          }
          return null
        })
        if (!restored) { writeUndoStack(eng, rest); return }
        // A log entry whose file changed since (another writer, a hand edit):
        // remove just that entry line, as the line-based undo always did.
        if (meta.entry && meta.label !== 'debrief') meta.files = null
        else throw new Error(`cannot undo the last ${meta.label === 'debrief' ? 'debrief' : 'write'} - ${restored.join(', ')} changed after it. Remove its entries by hand, then run fde log --undo --skip to move past it.`)
      }
      if (!Object.values(LOG_FILES).includes(meta.file) || !meta.entry) {
        throw new Error('corrupt .last-write - cannot undo')
      }
      const target = path.join(eng, meta.file)
      withFileLock(target, () => {
        const after = removeExactEntryLine(readEng(eng, meta.file), meta.entry)
        if (after == null) {
          throw new Error(`cannot undo - entry no longer in ${meta.file} (edited by hand?). Remove it manually.`)
        }
        atomicWriteFile(target, after.endsWith('\n') ? after : after + '\n', { soft: true })
      }, { soft: true })
      if (/\[signal:(red|amber|green|left)\]/i.test(meta.entry)) {
        const ledgerPath = path.join(eng, SIGNAL_LEDGER)
        withFileLock(ledgerPath, () => {
          const led = removeExactEntryLine(readEng(eng, SIGNAL_LEDGER), meta.entry)
          if (led != null) atomicWriteFile(ledgerPath, led.endsWith('\n') ? led : led + '\n', { soft: true })
        }, { soft: true })
      }
      writeUndoStack(eng, rest)
    })
  } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
  // The undo restores the state the next record wrote: stamp it with the undo commit.
  const restamp = hash => {
    if (!hash) return
    withFileLock(metaPath, () => {
      const stack = readUndoStack(eng)
      const top = stack[stack.length - 1]
      if (top && top.head) { top.head = hash; writeUndoStack(eng, stack) }
    })
  }
  if (skip) {
    // The skipped step stays in the record by choice: the next step's check
    // starts from the current memory commit.
    restamp(memoryHead(eng))
    console.log(`skipped the last ${meta.label === 'debrief' ? 'debrief' : 'write'} in the undo history; its entries stay in the record`)
    return
  }
  if (meta.files) {
    const files = Object.keys(meta.files)
    const hash = commitMemory(eng, meta.label === 'debrief' ? 'undo debrief' : `undo ${meta.label || 'write'}`, { files })
    restamp(hash)
    console.log(`undid last ${meta.label === 'debrief' ? 'debrief' : 'write'} → restored ${files.join(', ')}${hash ? ` @${hash}` : ''}`)
    return
  }
  const undoFiles = [meta.file]
  if (/\[signal:(red|amber|green|left)\]/i.test(meta.entry)) undoFiles.push(SIGNAL_LEDGER)
  const hash = commitMemory(eng, `undo ${meta.file}`, { files: undoFiles })
  restamp(hash)
  console.log(`undid last write → ${meta.file}${hash ? ` @${hash}` : ''}`)
}

function cmdLog(args) {
  args = args.slice()
  if (args[0] === '--undo') { cmdLogUndo({ skip: args.includes('--skip') }); return }
  let force = false
  const forceIdx = args.indexOf('--force')
  if (forceIdx !== -1) { force = true; args.splice(forceIdx, 1) }
  // --signal red|amber|green (contact only) → structured token computeSignals trusts
  let signal = ''
  const sigIdx = args.indexOf('--signal')
  if (sigIdx !== -1) {
    signal = (args[sigIdx + 1] || '').toLowerCase()
    if (!['red', 'amber', 'green'].includes(signal)) { console.error('usage: fde log contact <text> --signal red|amber|green'); process.exit(1) }
    args.splice(sigIdx, 2)
  }
  let retire = false
  const retireIdx = args.indexOf('--retire')
  if (retireIdx !== -1) { retire = true; args.splice(retireIdx, 1) }
  // Value flags: --reason / --owner (risk --retire), --date (accept).
  const takeOpt = name => {
    const i = args.indexOf(name)
    if (i === -1) return null
    const v = args[i + 1]
    if (v === undefined || v.startsWith('--')) { console.error(`${name} needs a value`); process.exit(1) }
    args.splice(i, 2)
    return v
  }
  const reason = takeOpt('--reason'), owner = takeOpt('--owner'), onDate = takeOpt('--date')
  const type = args[0]; const text = args.slice(1).join(' ')
  if ((reason !== null || owner !== null) && !retire) { console.error('--reason and --owner only apply to: fde log risk --retire'); process.exit(1) }
  if (onDate !== null && !['accept', 'decision', 'risk', 'contact', 'person', 'eval', 'drill', 'delivery'].includes(type)) { console.error('--date only applies to: fde log accept|decision|risk|contact|delivery|person|eval|drill'); process.exit(1) }
  // Same rule as debrief --date: a real date, not in the future.
  if (onDate !== null && (!isIsoDate(onDate) || onDate > new Date().toISOString().slice(0, 10))) {
    console.error(`usage: fde log ${type} ... --date YYYY-MM-DD (the date it happened: a real date, not in the future)`)
    process.exit(1)
  }
  const eng = resolveEngagement({ forWrite: true })
  if (!eng) { console.error(`no engagement - run: ${FDE} resume --init <name>`); process.exit(2) }
  if (type === 'accept' || type === 'person') {
    const hit = findSecretHit(args.slice(1).join(' '))
    if (hit && !force) { refuseSecret('log text', hit); process.exit(1) }
    if (hit && force) console.error(`warning: logging possible ${hit} (--force)`)
    // A table cell cannot hold a sealed block, and the name is echoed back.
    if (hasPrivateTag(args.slice(1).join(' '))) {
      console.error(`refused: ${type} input holds a <private> marker. A table row cannot seal private text - edit the file by hand and keep the block on its own lines.`)
      process.exit(1)
    }
    if (type === 'accept') logAccept(eng, args.slice(1), onDate)
    else logPerson(eng, text, onDate)
    return
  }
  // Writers for the receipts the gates read, so no agent hand-writes them.
  if (type === 'eval') {
    logEval(eng, { verdict: takeOpt('--verdict'), golden: takeOpt('--golden'), threshold: takeOpt('--threshold'), critical: takeOpt('--critical'), date: onDate, rest: args.slice(1) })
    return
  }
  if (type === 'drill') {
    const by = takeOpt('--by'), result = takeOpt('--result')
    logDrill(eng, { kind: args[1], by, result, date: onDate, rest: args.slice(2) })
    return
  }

  // fde log phase <land|discover|plan|ship|outcome|close> - advances portfolio phase (prove → outcome)
  if (type === 'phase') {
    const requested = (text || '').toLowerCase().trim()
    const phase = canonicalPhase(requested)
    if (!PHASES.includes(phase)) {
      console.error(`usage: fde log phase <${PHASES.join('|')}> (build = ship)`)
      process.exit(1)
    }
    // Entering plan (or jumping past it, or returning to it to replan) with a
    // CRITICAL assumption still OPEN.
    const LATE = ['plan', 'ship', 'outcome', 'close']
    const current = parsePhase(readClean(eng, 'context.md'))
    const gated = (LATE.includes(phase) && !LATE.includes(current)) || (phase === 'plan' && current !== 'plan')
    const blocking = gated ? openCriticalAssumptions(eng) : []
    // Entering close: the close checks doctor runs for phase close must pass.
    // Entering ship: a NO-SHIP verdict, or AI in scope with no eval receipt, blocks (the close checks).
    // A repeat close reruns the close checks: the record may have changed.
    const closing = phase === 'close' ? phaseGateIssues(eng, 'close')
      : phase === 'ship' && current !== 'ship' ? phaseGateIssues(eng, 'ship').filter(i => /NO-SHIP|no eval receipt|the eval receipt shows|cannot read the critical-fail count|not in the standard format|no eval verdict|, not SHIP|not provably older|eval run dated in the future/.test(i)) : []
    if (phase === 'close') for (const h of closeRecordChecks(eng).hints) console.log(`  note: ${h}`)
    if ((phase === 'ship' || phase === 'close') && aiScopeDeclared(eng) === 'no') console.log('  note: AI scope declared no in success.md - the eval gate is off')
    if ((blocking.length || closing.length) && !force) {
      const parts = []
      if (blocking.length) {
        parts.push(`${blocking.length} CRITICAL assumption(s) still OPEN in assumptions.md block ${phase}:\n` +
          blocking.map(a => `  - ${clipLine(masking.mask(a), 120)}`).join('\n') + '\n' +
          'Test them (or mark them TESTING / PARKED with a reason).')
      }
      if (closing.length) {
        parts.push(`${closing.length} ${phase} check(s) still fail (fde doctor shows the same after the move):\n` +
          closing.map(i => { const t = maskDisplay(i), c = clipLine(t, 800); return `  - ${c}${c.length < t.length ? '...' : ''}` }).join('\n'))
      }
      console.error(`refused: ${parts.join('\n')}\nResolve them, or pass --force if moving on is intentional.`)
      process.exit(1)
    }
    if (blocking.length) console.error(`warning: moving to ${phase} with ${blocking.length} CRITICAL assumption(s) still OPEN (--force)`)
    if (closing.length) console.error(`warning: moving to ${phase} with ${closing.length} ${phase} check(s) still failing (--force)`)
    // The method enforces drills at close: ship warns on a failed kill switch
    // or rollback drill.
    if (phase === 'ship') {
      const { ksFailLine: ksFail, rbFailLine: rbFail } = closeRecordChecks(eng)
      if (rbFail && rbFail !== ksFail) console.error(`warning: the latest rollback drill failed ("${clipLine(masking.mask(rbFail.replace(/^[-*+]\s+/, '')), 80)}") - ship goes ahead; close will require a passed rollback drill: fde log drill rollback --by "<name>" --result PASS`)
      for (const line of openNoShipDecisions(eng)) console.error(`warning: decision NO-SHIP on record ("${clipLine(masking.mask(line.replace(/^[-*+]\s+/, '')), 120)}"); resolve it or record a later decision`)
      if (ksFail) console.error(`warning: the latest kill switch drill failed ("${clipLine(masking.mask(ksFail.replace(/^[-*+]\s+/, '')), 80)}") - ship goes ahead; close will require a passed kill switch drill: fde log drill kill-switch --by "<name>" --result PASS`)
    }
    const hash = setContextPhase(eng, phase)
    console.log(`phase → ${phase}${PHASE_ALIASES[requested] ? ` (${requested} is the older name for ${phase})` : ''}${hash ? ` @${hash}` : ''}`)
    return
  }

  if (!LOG_FILES[type] || !text) { console.error(`usage: fde log <decision|risk|delivery|contact> <text> [--signal red|amber|green] [--date YYYY-MM-DD (decision|risk|contact|delivery)] [--force]\n       end the text with [source: who, date] (e.g. [source: kickoff 2026-10-20]) or it is saved as a CLAIM\n       fde log risk --retire <text> [--reason "<why>"] [--owner <who>]\n       fde log accept "<slice>" "<who, YYYY-MM-DD>" [source: who, date] [--date YYYY-MM-DD]\n       fde log person "Who|Role|Signal|Last evidence|Notes" [--date YYYY-MM-DD]\n       fde log eval --verdict SHIP|NO-SHIP --golden P/T --threshold X --critical N [--date YYYY-MM-DD]\n       fde log drill rollback|kill-switch --by "<name>" --result PASS|FAIL [--date YYYY-MM-DD]\n       fde log phase <${PHASES.join("|")}> (build = ship)\n       fde log --undo [--skip]`); process.exit(1) }
  if (signal && type !== 'contact') { console.error('--signal only applies to: fde log contact'); process.exit(1) }
  if (retire && type !== 'risk') { console.error('--retire only applies to: fde log risk'); process.exit(1) }
  const hit = findSecretHit(text)
  if (hit && !force) { refuseSecret('log text', hit); process.exit(1) }
  if (hit && force) console.error(`warning: logging possible ${hit} (--force)`)
  if (retire) {
    for (const extra of [reason, owner]) {
      const h = extra && findSecretHit(extra)
      if (h && !force) { refuseSecret('log text', h); process.exit(1) }
    }
    ensureMemoryGit(eng)
    const snaps = snapshotFiles(eng, ['risks.md'])
    const { n, blocked } = retireOpenRisks(eng, text, { reason: reason || '', owner: owner || '' })
    if (blocked) {
      console.error(`refused: ${blocked} matching line(s) in risks.md open, close or sit inside a comment or <private> block - moving them would break the block. Edit those lines in risks.md by hand; nothing was retired.`)
      process.exit(1)
    }
    if (!n) { console.error('no open risk matched that text'); process.exit(1) }
    recordLastWrite(eng, 'risks.md', snaps)
    const hash = commitMemory(eng, 'retire risk', { files: ['risks.md'] })
    console.log(`retired ${n} risk(s) → risks.md${hash ? ` @${hash}` : ''}`)
    if (!reason) console.log('  note: no --reason, so the retired line does not say why. Add --reason "<why>" [--owner <who>] next time.')
    return
  }
  if (type === 'delivery' && text.includes('|')) {
    let cells
    try { cells = deliveryCells(text) } catch (error) { console.error(error.message); process.exitCode = 1; return }
    const rowIssue = ledgerRowIssue(cells, { measuredDate: onDate || '' })
    if (rowIssue) { console.error(`refused: ${rowIssue}`); process.exitCode = 1; return }
    // The same note debrief prints: a pending row over an accepted one.
    const plan = deliveryRowPlan(eng, cells, { ownDate: true, date: onDate || new Date().toISOString().slice(0, 10) })
    // Without --date the row carries the log day, marked: it is not a
    // measurement date, and accept never checks against it.
    const loggedDay = new Date().toISOString().slice(0, 10)
    if (appendValueLedgerRow(eng, cells, { date: onDate || loggedDay }).duplicate) {
      console.log('already logged: the value ledger in delivery.md has this exact row - nothing written')
      return
    }
    if (!onDate) lockedAppendFile(loggedRowsPath(eng), `${ledgerRowKey([loggedDay, ...cells])}\n`)
    const hash = memoryHead(eng)
    console.log(`logged \u2192 delivery.md (value ledger)${hash ? ` @${hash}` : ''}`)
    if (plan.replacesAccepted) console.log(`  note: replaces accepted row (${plan.replacesAccepted}) - this row is now current; fde log --undo takes it back`)
    return
  }
  const date = onDate || new Date().toISOString().slice(0, 10)
  const entry = datedEntry(eng, date, text, signal || '')
  appendLogEntry(eng, type, entry)
  const hash = memoryHead(eng)
  console.log(`logged → ${LOG_FILES[type]}${signal ? ` (signal:${signal})` : ''}${hash ? ` @${hash}` : ''}`)
  if (type === 'decision' && !hasSource(text)) {
    console.log('note: no source found, so this decision counts as a claim. Add where it was decided: [source: kickoff 2026-10-20], a PR reference or a URL.')
  } else if (!hasSource(text)) {
    console.log(`  note: no source found, so this ${type} entry counts as a claim. Add where it came from: [source: who, date], a PR reference or a URL.`)
  }
  // A dated bullet is a note; the ship gate reads the ledger. Say what this did
  // NOT do, once, so promised→measured→accepted does not quietly stay unassembled.
  if (type === 'delivery' && !parseValueLedger(eng, { decisions: false }).rows.length) {
    console.log('  note: no value ledger row yet - "accepted by" is what a sponsor argues with. Add the row in delivery.md ## Value ledger (promised | measured | accepted by).')
  }
  if (type === 'contact' && !signal) {
    console.log('  note: no --signal, so trust is unchanged - prep and status show people who carry a signal.')
  }
}

// fde log eval --verdict SHIP|NO-SHIP --golden P/T --threshold X --critical N [--date D]
// Appends a dated run block to evals.md in the standard receipt format. The
// verdict is checked against the numbers: SHIP is refused when critical fails
// are above 0 or the golden score misses the bar.
const EVAL_USAGE = 'usage: fde log eval --verdict SHIP|NO-SHIP --golden P/T --threshold X --critical N [--date YYYY-MM-DD]   (X: 90% | 18/20 | 0.9)'
function logEval(eng, { verdict, golden, threshold, critical, date, rest }) {
  const fail = why => { console.error(`${EVAL_USAGE}\n${why}`); process.exit(1) }
  if (rest.length) fail(`unexpected argument: ${rest[0]}`)
  const v = String(verdict || '').toUpperCase().replace(/\s+/g, '-')
  if (!['SHIP', 'NO-SHIP'].includes(v)) fail('--verdict must be SHIP or NO-SHIP')
  const g = String(golden || '').match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/)
  if (!g || Number(g[2]) === 0 || Number(g[1]) > Number(g[2])) fail('--golden must be P/T with P <= T, such as 19/20')
  if (!/^\d+$/.test(String(critical || ''))) fail('--critical must be a whole number, such as 0')
  const th = String(threshold || '').replace(/\s+/g, '')
  // A bare whole number (1, 18) is unclear next to P/T: a count or a rate?
  if (/^\d+$/.test(th)) fail(`--threshold ${th} is unclear - write it as a percent (90%) or a fraction of the golden set (18/20)`)
  if (!/^\d+(?:\.\d+)?(?:%|\/\d+)?$/.test(th)) fail('--threshold must be a percent (90%) or a fraction (18/20 or 0.9)')
  // A bar of zero passes every run: it is not a bar.
  if (Number(th.replace(/[%].*$|\/.*$/, '')) <= 0) fail(`--threshold ${th} is not a bar - write the agreed pass rate, such as 90% or 18/20`)
  const day = date || new Date().toISOString().slice(0, 10)
  const lines = [`- Critical fails: ${Number(critical)}`, `- Golden: ${g[1]}/${g[2]} (threshold: ${th})`]
  // The same reader the gate uses decides whether the numbers pass.
  const blockers = standardReceiptBlockers(lines.join('\n'))
  if (blockers.includes('nonstandard')) fail(`the threshold ${th} does not fit ${g[1]}/${g[2]}`)
  if (v === 'SHIP' && blockers.length) {
    console.error(`refused: --verdict SHIP but the numbers say NO-SHIP (${blockers.join('; ')}). Fix and re-run the eval, or log --verdict NO-SHIP.`)
    process.exit(1)
  }
  ensureMemoryGit(eng)
  const p = path.join(eng, 'evals.md')
  const snaps = snapshotFiles(eng, ['evals.md'])
  let run = 1
  withFileLock(p, () => {
    const md = readEng(eng, 'evals.md') || '# Evals\n'
    // The writer records the order of same-day runs in the heading, so a later
    // rerun on the same day is provably newer than the run above it.
    for (const h of md.matchAll(/^#{1,6}\s+Eval run (\d{4}-\d{2}-\d{2}) \(fde log eval, run (\d+)\)/gim)) if (h[1] === day) run = Math.max(run, Number(h[2]) + 1)
    const block = `## Eval run ${day} (fde log eval, run ${run})\n\n${lines.join('\n')}\n- **Verdict:** ${v}\n`
    atomicWriteFile(p, `${md.replace(/\n*$/, '\n')}\n${block}`)
  })
  recordLastWrite(eng, 'evals.md', snaps)
  const hash = commitMemory(eng, 'log eval', { files: ['evals.md'] })
  console.log(`logged \u2192 evals.md: eval run ${day}, ${v} (golden ${g[1]}/${g[2]}, threshold ${th}, critical fails ${Number(critical)})${hash ? ` @${hash}` : ''}`)
}

// fde log drill rollback|kill-switch --by "<name>" --result PASS|FAIL [--date D]
// Writes the standard drill line under ## Drill log in runbook.md.
const DRILL_USAGE = 'usage: fde log drill rollback|kill-switch --by "<name>" --result PASS|FAIL [--date YYYY-MM-DD]'
function logDrill(eng, { kind, by, result, date, rest }) {
  const fail = why => { console.error(`${DRILL_USAGE}\n${why}`); process.exit(1) }
  if (rest.length) fail(`unexpected argument: ${rest[0]}`)
  const subject = { rollback: 'Rollback', 'roll-back': 'Rollback', 'kill-switch': 'Kill switch', killswitch: 'Kill switch' }[String(kind || '').toLowerCase()]
  if (!subject) fail('name the drill: rollback or kill-switch')
  const name = stripControlChars(String(by || '')).replace(/\s+/g, ' ').trim()
  if (!name || /[[\]|<>]/.test(name) || hasPrivateTag(name)) fail('--by needs the name of who rehearsed it (no brackets, pipes or tags)')
  const res = String(result || '').toUpperCase()
  if (!['PASS', 'FAIL'].includes(res)) fail('--result must be PASS or FAIL')
  const day = date || new Date().toISOString().slice(0, 10)
  ensureMemoryGit(eng)
  const p = path.join(eng, 'runbook.md')
  const snaps = snapshotFiles(eng, ['runbook.md'])
  const entry = `- ${subject}: rehearsed by ${name} on ${day}: ${res}`
  withFileLock(p, () => {
    const md = readEng(eng, 'runbook.md') || '# Runbook\n'
    atomicWriteFile(p, appendUnderSection(md, 'Drill log', entry).replace(/\n*$/, '\n'))
  })
  recordLastWrite(eng, 'runbook.md', snaps)
  const hash = commitMemory(eng, 'log drill', { files: ['runbook.md'] })
  console.log(`logged \u2192 runbook.md ## Drill log: ${masking.mask(entry.slice(2))}${hash ? ` @${hash}` : ''}`)
}

// fde log accept "<slice>" "<who, YYYY-MM-DD>" [source: ...] [--date YYYY-MM-DD]
// The ledger is append-only: acceptance is a new row that copies the latest
// row for the slice and names who accepted it. Readers take the latest row.
function logAccept(eng, rest, onDate) {
  const usage = 'usage: fde log accept "<slice>" "<who, YYYY-MM-DD>" [source: who, date] [--date YYYY-MM-DD]'
  const slice = String(rest[0] || '').trim()
  let tail = rest.slice(1).join(' ')
  const source = (tail.match(/\[source:[^\]]*\]/i) || [])[0] || ''
  tail = tail.replace(/\[source:[^\]]*\]/gi, ' ').replace(/\s+/g, ' ').trim()
  if (!slice || !tail) { console.error(usage); process.exit(1) }
  const stated = (tail.match(/\b(\d{4}-\d{2}-\d{2})\b/) || [])[1] || ''
  const who = tail.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ').replace(/[,;]+/g, ' ').replace(/\s+/g, ' ').trim()
  const today = new Date().toISOString().slice(0, 10)
  const date = onDate || stated || today
  if (!isIsoDate(date) || date > today) { console.error(`${usage}\nthe acceptance date must be a real date, not in the future`); process.exit(1) }
  if (!looksLikePersonName(who)) {
    console.error(`refused: the who value is not a person name - acceptance needs the named customer-side person, not a team or role.\n${usage}`)
    process.exit(1)
  }
  const { rows } = parseValueLedger(eng, { decisions: false })
  const key = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()
  const latest = [...rows].reverse().find(r => key(r.slice) === key(slice))
  if (!latest) {
    const known = [...new Set(rows.map(r => r.slice).filter(Boolean))]
    console.error(`refused: no value ledger row for that slice. Known slices: ${known.length ? known.map(s => `"${clipLine(masking.mask(s), 60)}"`).join(', ') : '(none - add one with fde log delivery "Slice|Bucket|Promised|Measured|Accepted by|Evidence|Rollback")'}`)
    process.exit(1)
  }
  // The measurement: the first row of the slice that records the current
  // measured value and is not itself an acceptance or a withdrawal. Its date
  // counts only when it is explicit (see explicitMeasurementDate).
  const measuredAt = rowMeasuredAt(rows, latest, inexplicitRowKeys(eng))
  const acceptIssue = ledgerRowIssue([latest.slice, latest.bucket, latest.promised, latest.measured, `${who} ${date}`, '', latest.rollback], { measuredAt })
  if (acceptIssue) { console.error(`refused: ${acceptIssue}${/bucket/.test(acceptIssue) ? '; fix the row in delivery.md first' : ''}`); process.exit(1) }
  if (latest.state === 'unmeasured') {
    console.error(`refused: slice "${clipLine(masking.mask(latest.slice), 60)}" has no measured result yet - log the measurement first; acceptance accepts a measured number`)
    process.exit(1)
  }
  // The new row carries a source only when this command supplies one: an old
  // [source: ...] is the source of the earlier claim, not of this acceptance.
  // A pending or blank Evidence cell is a placeholder that the source replaces.
  // With a new source, the earlier measurement source stays next to it, unless
  // the latest row was itself an acceptance: its source belongs to the
  // acceptance this row replaces.
  const kept = String(latest.evidence || '').replace(/\[source:[^\]]*\]/gi, ' ').replace(/\s+/g, ' ').trim()
  const priorAcceptance = Boolean(require('./lib/value-ledger').acceptanceName(latest.accepted))
  const withSources = priorAcceptance ? kept : String(latest.evidence || '').replace(/\s+/g, ' ').trim()
  const placeholder = !kept || PENDING_CELL_RE.test(kept)
  // The acceptance source goes first: the ledger checks judge the first [source:]
  // tag, and that must be the acceptance evidence, not the measurement source.
  const evidence = source
    ? (placeholder ? [source, priorAcceptance ? '' : (String(latest.evidence || '').match(/\[source:[^\]]*\]/gi) || []).join(' ')].filter(Boolean).join(' ') : `${source} ${withSources}`)
    : (placeholder || evidenceSource(kept) ? 'pending' : kept)
  // Copy the latest row by header name. The row is dated on the acceptance date,
  // so an acceptance given before a later withdrawal never reads as current.
  // Readers order rows by date, so a row dated before the row it accepts would
  // read as history. When the result was logged after the customer accepted
  // it, the row takes the result's date; the Accepted by cell keeps the
  // acceptance date. A withdrawal is never re-dated: an acceptance given
  // before it stays older.
  // An undated row sorts on the date of the dated row above it in its slice,
  // so the acceptance row must sort at or after that date too.
  const isoIn = r => (String(r.date || '').match(/\d{4}-\d{2}-\d{2}/) || [''])[0]
  const latestDate = isoIn(latest) || rows.slice(0, rows.indexOf(latest)).filter(r => key(r.slice) === key(slice)).map(isoIn).filter(Boolean).pop() || ''
  const withdrawn = /withdrawal/i.test(latest.acceptanceIssue || '')
  const rowDate = latestDate && latestDate > date && !withdrawn ? latestDate : date
  const set = [[/^date$/i, rowDate], [/accepted by/i, `${who} ${date}`], [/^acceptance status$/i, 'accepted'], [/evidence/i, evidence]]
  const byHeader = latest.cells.map(([h, v]) => [h, (set.find(([rx]) => rx.test(h)) || [null, v])[1]])
  appendValueLedgerRow(eng, [latest.slice, latest.bucket, latest.promised, latest.measured, `${who} ${date}`, evidence, latest.rollback], { date: rowDate, byHeader })
  const now = [...parseValueLedger(eng, { decisions: false }).rows].reverse().find(r => key(r.slice) === key(slice))
  const hash = memoryHead(eng)
  console.log(`logged → delivery.md (value ledger): ${masking.mask(latest.slice)} accepted by ${masking.mask(who)} ${date}${hash ? ` @${hash}` : ''}`)
  // An acceptance by someone other than the named signer: say so.
  const signerOnRecord = ((readClean(eng, 'success.md').match(/^\*\*Stakeholder who signs off:\*\*[^\S\n]*(.*)$/m) || [])[1] || '').replace(/\[source:[^\]]*\]/gi, '').trim()
  if (signerOnRecord && !signerPlaceholder(signerOnRecord) && signerNameKey(who) !== signerNameKey(signerOnRecord)) console.log(`  note: accepted by ${masking.mask(who)}; signer on record is ${masking.mask(signerOnRecord)}`)
  if (!measuredAt) console.log('  note: measurement date unknown; acceptance date not checked - log the measurement with fde log delivery --date, or a date in Measured or Evidence')
  // No measurement date to check against: a year typo would pass, so warn
  // when the acceptance is far older than the day the row was logged.
  const loggedOn = isoIn(latest)
  const gapDays = loggedOn ? Math.round((Date.parse(loggedOn) - Date.parse(date)) / 86400000) : 0
  if (!measuredAt && gapDays > 60) console.log(`  warning: acceptance date ${date} is ${gapDays} days before this row was logged; check the year`)
  if (!source) console.log('  note: this acceptance has no source, so it reads as a claim. Run it again with [source: who, date] when you have one.')
  else if (now && now.state !== 'accepted') {
    console.log(`  note: the row still reads as ${now.state}${now.acceptanceIssue ? ` (${now.acceptanceIssue})` : ''}${now.evidenceMissing ? ' - Evidence has no source; add [source: who, date]' : ''}`)
  }
}

// The people table in stakeholders.md: the first table with a Who/Name column
// and a Role column (else the first with Who/Name), never the decision-rights table.
const PEOPLE_HEADER = '| Who | Role | Signal | Last evidence | Notes |'
const PEOPLE_RULE = '|-----|------|--------|---------------|-------|'
function logPerson(eng, text, onDate = null) {
  const usage = 'usage: fde log person "Who|Role|Signal|Last evidence|Notes"   (Signal: green|amber|red|unknown, or left when the person no longer works on this)'
  const cells = String(text || '').split('|').map(c => stripControlChars(c).replace(/\s+/g, ' ').trim())
  const [who, role = '', signal = '', evidence = '', notes = ''] = cells
  if (cells.length < 3) { console.error(`${usage}\nneed at least Who|Role|Signal, separated by |`); process.exit(1) }
  if (!who || cells.length > 5) { console.error(usage); process.exit(1) }
  if (!/^(green|amber|red|unknown|left)$/i.test(signal)) { console.error(`${usage}\nSignal must be green, amber, red, unknown or left`); process.exit(1) }
  const want = { who, role, signal: signal.toLowerCase(), evidence, notes }
  // The signal is dated from its evidence: the date in the Last evidence cell,
  // else --date. With neither, the signal is "[undated]", never today: an
  // undated signal never outranks a dated one.
  const today = new Date().toISOString().slice(0, 10)
  const evidenceDate = (String(evidence).match(new RegExp(ANY_DATE_RE.source, 'gi')) || []).map(parseAnyDate).filter(d => d && d <= today).pop() || ''
  let signalDate = evidenceDate || onDate || ''
  // The latest signal on record for this person, by date. A newer one stays current.
  const personKey = signalFullKey(who)
  const firstKey = signalSubjectKey(who)
  const onRecord = /^(green|amber|red|left)$/.test(want.signal) ? parseSignalHistoryEntries(eng)
    .filter(h => signalFullKey(h.text) === personKey || (personKey === firstKey && signalSubjectKey(h.text) === firstKey))
    .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0).pop() : null
  // No date of its own (no --date, no date in Last evidence) over a dated
  // current signal: history, on the current signal's date, written before it.
  const undatedOverDated = !evidenceDate && !onDate && onRecord && onRecord.date && onRecord.signal !== want.signal ? onRecord : null
  if (undatedOverDated) signalDate = onRecord.date
  const newerOnRecord = undatedOverDated || (onRecord && onRecord.date > signalDate && onRecord.signal !== want.signal ? onRecord : null)
  if (newerOnRecord) want.signal = newerOnRecord.signal
  const incoming = signal.toLowerCase()
  const cols = { who: /name|who/i, role: /^role$/i, signal: /stance|signal/i, evidence: /evidence/i, notes: /notes?/i }
  ensureMemoryGit(eng)
  const p = path.join(eng, 'stakeholders.md')
  const snaps = snapshotFiles(eng, ['stakeholders.md', SIGNAL_LEDGER])
  let action = 'added'
  let refusal = ''
  let stored = who, before = ''
  withFileLock(p, () => {
    let md = readEng(eng, 'stakeholders.md') || '# Stakeholders\n'
    const lines = md.split('\n')
    // Table blocks with their line ranges; skip lines inside HTML comments and
    // inside <private> blocks, so a parse never splits a sealed block.
    const blocks = []
    const depthAfter = []
    let inComment = false
    let depth = 0
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim()
      const before = depth
      for (const m of lines[i].matchAll(PRIVATE_TAG)) depth = m[1] ? Math.max(0, depth - 1) : depth + 1
      depthAfter[i] = depth
      if (inComment) { if (t.includes('-->')) inComment = false; continue }
      if (t.startsWith('<!--') && !t.includes('-->')) { inComment = true; continue }
      if (before > 0) continue
      // A row that opens a sealed block ends in the opener, not a pipe.
      if (/^\|.*\|$/.test(t) || (/^\|/.test(t) && depth > 0)) {
        const last = blocks[blocks.length - 1]
        if (last && last.end === i - 1) last.end = i
        else blocks.push({ start: i, end: i })
      }
    }
    const withHeaders = blocks.map(b => ({ ...b, headers: tableCells(lines[b.start].trim()) }))
      .filter(b => colIndex(b.headers, cols.who) !== -1 && colIndex(b.headers, RIGHTS_DECISION) === -1)
    const table = withHeaders.find(b => colIndex(b.headers, cols.role) !== -1) || withHeaders[0]
    const render = cs => `| ${cs.map(c => String(c || '').replace(/\|/g, '\\|')).join(' | ')} |`
    if (!table) {
      const row = render([who, role, want.signal, newerOnRecord ? '' : evidence, notes])
      const block = `${PEOPLE_HEADER}\n${PEOPLE_RULE}\n${row}\n`
      const hist = lines.findIndex(l => /^#{1,6}\s+Signal history\b/i.test(l.trim()))
      const at = hist === -1 ? lines.length - 1 : hist - 1
      if (at >= 0 && depthAfter[at] > 0) { refusal = 'the place for the people table is inside a <private> block'; return }
      if (hist === -1) md = `${md.replace(/\n*$/, '\n\n')}${block}`
      else { lines.splice(hist, 0, block); md = lines.join('\n') }
    } else {
      const idx = Object.fromEntries(Object.entries(cols).map(([k, rx]) => [k, colIndex(table.headers, rx)]))
      let found = -1
      for (let i = table.start + 1; i <= table.end; i++) {
        const t = lines[i].trim()
        if (isTableSep(t)) continue
        if ((tableCells(t)[idx.who] || '').trim().toLowerCase() === who.toLowerCase()) { found = i; break }
      }
      // Rewriting a row that holds or opens a sealed block would drop its marker
      // and leave the private text in the clear; a new row below an opener would
      // land inside the block.
      if (found !== -1 && hasPrivateTag(lines[found])) { refusal = 'that row holds a <private> block'; return }
      if (found === -1 && depthAfter[table.end] > 0) { refusal = 'the last row of the people table opens a <private> block'; return }
      const base = found === -1 ? table.headers.map(() => '') : tableCells(lines[found].trim())
      while (base.length < table.headers.length) base.push('')
      // Who matches without case; the stored spelling stays.
      if (found !== -1) {
        stored = (base[idx.who] || who).trim()
        before = idx.signal === -1 ? '' : String(base[idx.signal] || '').trim().toLowerCase()
      }
      // An older backfill keeps the row that belongs to the current color: only
      // the color may change; its evidence goes to the history entry alone.
      const keep = k => newerOnRecord && (found !== -1 ? k !== 'signal' : k === 'evidence')
      for (const [k, i] of Object.entries(idx)) if (i !== -1 && (k === 'who' || (want[k] && !keep(k)))) base[i] = k === 'who' ? stored : want[k]
      const row = render(base.slice(0, table.headers.length))
      if (found === -1) lines.splice(table.end + 1, 0, row)
      else { lines[found] = row; action = 'updated' }
      md = lines.join('\n')
    }
    atomicWriteFile(p, md.endsWith('\n') ? md : md + '\n')
  })
  if (refusal) {
    console.error(`refused: ${refusal}. Edit that row in stakeholders.md by hand and keep the <private> block whole.`)
    process.exit(1)
  }
  // A new color is a trust change: log it under Signal history (and the CLI
  // ledger) in the same write, so status and prep see it with a date.
  const files = ['stakeholders.md']
  if (newerOnRecord) {
    // The older evidence is history: logged on its own date, so the newer
    // signal stays current, and the table keeps the newer color.
    const entry = datedEntry(eng, signalDate, `${stored}: signal ${incoming} (fde log person; ${undatedOverDated ? 'undated' : 'older'} evidence${evidence ? `: ${evidence}` : ''})`, incoming)
    if (undatedOverDated) insertSignalHistory(eng, entry, signalDate, onRecord.text)
    else {
      withFileLock(p, () => atomicWriteFile(p, appendUnderSection(readEng(eng, 'stakeholders.md'), 'Signal history', entry)))
      lockedAppendFile(path.join(eng, SIGNAL_LEDGER), `${entry}\n`)
    }
    files.push(SIGNAL_LEDGER)
  } else if (/^(green|amber|red|left)$/.test(want.signal) && (want.signal !== before || (onRecord && (onRecord.signal !== want.signal || (signalDate && !onRecord.date))))) {
    // The table can be behind the history: a contact entry changes the current
    // signal and not the table, so both are compared.
    // A dated entry for a person whose current signal is undated is written
    // even in the same colour: the date is the news.
    const change = want.signal === before ? `${want.signal} (fde log person; dated)` : `${before && before !== 'unknown' ? `${before} -> ` : ''}${want.signal} (fde log person)`
    const entry = datedEntry(eng, signalDate, `${stored}: signal ${change}`, want.signal)
    withFileLock(p, () => atomicWriteFile(p, appendUnderSection(readEng(eng, 'stakeholders.md'), 'Signal history', entry)))
    lockedAppendFile(path.join(eng, SIGNAL_LEDGER), `${entry}\n`)
    files.push(SIGNAL_LEDGER)
  }
  recordLastWrite(eng, 'stakeholders.md', snaps)
  const hash = commitMemory(eng, 'log person', { files })
  console.log(`${action} → stakeholders.md people table: ${masking.mask(stored)}${hash ? ` @${hash}` : ''}`)
  if (undatedOverDated) console.log(`  ${UNDATED_SIGNAL_NOTE} (${newerOnRecord.signal} from ${newerOnRecord.date} stays current: ${signalEntryShown(newerOnRecord)})`)
  else if (newerOnRecord) console.log(`  older signal kept as history; ${newerOnRecord.signal} from ${newerOnRecord.date} stays current: ${signalEntryShown(newerOnRecord)}`)
  else if (!signalDate && /^(green|amber|red|left)$/.test(want.signal) && want.signal !== before) console.log('  undated signal: pass --date to date it')
}
// A signal history entry as the hints quote it: its text and source, masked.
function signalEntryShown(h) {
  return `"${clipLine(masking.mask(String(h.text || '')), 120)}"`
}

// Decisions that say NO-SHIP ("NO-SHIP until ...", "no ship until ...", "do
// not ship ...") from the named signer (any person when no signer is named),
// with no later decision from that person about shipping. The ship gate warns
// on them; it does not refuse.
function openNoShipDecisions(eng) {
  const success = readClean(eng, 'success.md')
  const signer = signerNameKey(((success.match(/^\*\*Stakeholder who signs off:\*\*[^\S\n]*(.*)$/m) || [])[1] || ''))
  // The people who can say NO-SHIP: the acceptance signer and the release
  // owner (release authority in success.md or stakeholders.md).
  const people = [signer, ...releaseOwnerNames(eng)].filter(Boolean)
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const names = p => [p, p.split(' ')[0]]
  const named = l => people.filter(p => names(p).some(n => new RegExp(`\\b${esc(n)}\\b`, 'i').test(l)))
  const entries = readClean(eng, 'decisions.md').split('\n').filter(l => LOG_ENTRY_RE.test(l))
  const body = l => l.replace(/^\s*[-*+]\s+\[[^\]]*\]\s*(?:\[@[^\]]*\]\s*)*/, '')
  const dateOf = l => (l.match(/^\s*[-*+]\s+\[(\d{4}-\d{2}-\d{2})\]/) || [])[1] || ''
  const noShip = l => /^(?:NO[\s-]?SHIP\b|no\s+ship\s+until\b|do\s+not\s+ship\b|don'?t\s+ship\b)/i.test(body(l))
  // Only an explicit SHIP, go or lift clears a NO-SHIP: "ship date moves"
  // does not.
  const clears = l => {
    const b = body(l).replace(/\[source:[^\]]*\]/gi, '')
    return /\blift(?:s|ed|ing)?\b/i.test(b) || /(?<!NO[\s-]?)\bSHIP\b/.test(b) || /\bGO\b/.test(b) ||
      /\b(?:cleared|approved|ok|okay|good)\s+to\s+(?:ship|go(?:\s+live)?)\b/i.test(b) || /\bgo[\s-]+ahead\b|\bgo\s+decision\b|\bdecision\s*:\s*go\b/i.test(b)
  }
  const out = []
  entries.forEach((l, i) => {
    if (!noShip(l)) return
    const who = named(l)
    if (people.length && !who.length) return
    // A later decision from the same person that clears it resolves it:
    // below in the file, or dated after it. An undated one never outranks a date.
    const later = entries.some((x, j) => x !== l && (!people.length || named(x).some(p => who.includes(p))) && !noShip(x) && clears(x) &&
      (dateOf(l) && dateOf(x) ? dateOf(x) > dateOf(l) || (dateOf(x) === dateOf(l) && j > i) : dateOf(l) ? false : j > i))
    if (!later) out.push(l.trim())
  })
  return out
}
// Release owners: "**Release authority:** Name ..." (or Release owner) in
// success.md, and people rows or decision-rights rows in stakeholders.md that
// give a person release authority. Lower-cased names.
function releaseOwnerNames(eng) {
  const out = []
  const lead = s => (String(s || '').replace(/\[source:[^\]]*\]/gi, '').match(/^\s*([A-Z][\w'-]+(?:\s+[A-Z][\w'-]+){0,3})/) || [])[1] || ''
  for (const m of readClean(eng, 'success.md').matchAll(/^\*\*Release (?:authority|owner|approver):\*\*[^\S\n]*(.*)$/gim)) out.push(lead(m[1]))
  const stake = readClean(eng, 'stakeholders.md')
  for (const m of stake.matchAll(/^\*\*Release (?:authority|owner|approver):\*\*[^\S\n]*(.*)$/gim)) out.push(lead(m[1]))
  for (const t of parseMdTables(stripTemplateNoise(stake))) {
    const who = colIndex(t.headers, /^(?:who|name)$/i)
    const dec = colIndex(t.headers, RIGHTS_DECISION)
    if (who === -1) continue
    for (const row of t.rows) {
      const releaseRow = dec !== -1 ? /\b(?:release|go-?live|go\/no-?go)\b/i.test(row[dec] || '') : row.some(c => /\brelease (?:authority|owner)\b|\bapproves (?:production )?releases\b/i.test(c || ''))
      if (releaseRow) out.push(lead(row[who]))
    }
  }
  return [...new Set(out.filter(n => n && looksLikePersonName(n)).map(n => n.toLowerCase()))]
}

// assumptions.md rule: a CRITICAL assumption still OPEN blocks plan.
function openCriticalAssumptions(eng) {
  const out = []
  for (const t of parseMdTables(stripTemplateNoise(readClean(eng, 'assumptions.md')))) {
    const idx = { text: colIndex(t.headers, /^assumption$/i), blast: colIndex(t.headers, /blast/i), status: colIndex(t.headers, /^status$/i) }
    if (Object.values(idx).includes(-1)) continue
    for (const row of t.rows) {
      const text = (row[idx.text] || '').trim()
      if (text && /\bCRITICAL\b/i.test(row[idx.blast] || '') && /\bopen\b/i.test(row[idx.status] || '')) out.push(text)
    }
  }
  return out
}

function setContextPhase(eng, phase) {
  ensureMemoryGit(eng)
  const p = path.join(eng, 'context.md')
  let from = null, changed = false
  withFileLock(p, () => {
    let md = readEng(eng, 'context.md')
    if (!md) md = '# Engagement context\n\n'
    const before = md
    from = (md.match(/\*\*Phase:\*\*\s*.*/i) || [])[0] || null
    if (/\*\*Phase:\*\*/i.test(md)) {
      md = md.replace(/\*\*Phase:\*\*\s*.*/i, `**Phase:** ${phase}`)
    } else {
      md = md.replace(/\n*$/, `\n\n**Phase:** ${phase}\n`)
    }
    const today = new Date().toISOString().slice(0, 10)
    if (/\*\*Last updated:\*\*/i.test(md)) {
      md = md.replace(/\*\*Last updated:\*\*[ \t]*.*/i, `**Last updated:** ${today}`)
    }
    changed = before !== md
    atomicWriteFile(p, md.endsWith('\n') ? md : md + '\n')
  })
  // A phase change is one undo step. It records only the Phase line, not the
  // whole file, so a hook that appends to context.md (capture, preserve) never
  // blocks it: undo puts the old Phase line back while the new one is in place.
  if (changed) pushUndo(eng, { phase: { from, to: `**Phase:** ${phase}` }, file: 'context.md', label: `phase ${phase}`, at: new Date().toISOString() })
  const hash = commitMemory(eng, `phase ${phase}`, { files: ['context.md'] })
  // Proactive warn at the moment it matters - don't wait for Monday hygiene.
  if (phase === 'ship' || phase === 'close') {
    const open = countOpenRisks(eng)
    if (open > 0) {
      process.stderr.write(
        `⚠ phase → ${phase} with ${open} open risk(s) still live - retire, hand off, or keep them intentional\n` +
        '  say "@fde clean up the fieldbook" to walk the list (or: fde doctor)\n'
      )
    }
  }
  return hash
}


// Meeting notes → structured memory. Deterministic routing, zero AI: lines that
// start with decision:/risk:/delivery:/contact:/next: (case-insensitive) go to
// their LOG_FILES target as dated bullets; everything else lands in context.md
// as one dated debrief block. contact: lines may carry an inline [signal:x]
// token anywhere in the text - preserved verbatim so computeSignals can trust it.
// --smart: thin heuristic propose (existing prefixes + light keywords). Not a
// brain - the agent rewrites .debrief-propose with prefixes; --apply commits.
// --dry-run prints the routing without writing anything.
function inferContactSignal(text) {
  const t = String(text)
  if (/\b(hostile|blocker|fired|refused|walked out|\bred\b|escalat(?:ed|ion) to (?:cto|legal))\b/i.test(t)) return 'red'
  if (/\b(gone quiet|unresponsive|skipped|cooling|seemed cold|no-show|missed the|amber)\b/i.test(t)) return 'amber'
  if (/\b(champion|helping|opened the|warming|supportive|on board|\bgreen\b|saw demo)\b/i.test(t)) return 'green'
  return ''
}

function looksLikePersonLine(text) {
  // "Denise …" / "Randy opened…" - capitalized subject + field verb.
  return /^[A-Z][a-z]{1,20}\b/.test(text) &&
    /\b(helping|quiet|skipped|said|will|opened|resistant|champion|warm|cold|unresponsive|demo|sheet|slack)\b/i.test(text)
}

function smartProposeText(input) {
  const out = []
  for (const raw of input.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    let bare = line
      .replace(/^[-*+]\s+/, '')
      .replace(/^\*\*(decision|risk|delivery|contact|next):?\*\*:?\s*/i, '$1: ')
    if (/^decided:\s+/i.test(bare)) {
      out.push(`decision: ${bare.replace(/^decided:\s+/i, '')}`)
      continue
    }
    if (/^(decision|risk|delivery|contact|next|signer):\s*/i.test(bare)) {
      let routed = bare.replace(/^(decision|risk|delivery|contact|next|signer):\s*/i, (m, t) => `${t.toLowerCase()}: `)
      if (/^contact:/i.test(routed) && !/\[signal:(red|amber|green|left)\]/i.test(routed)) {
        const sig = inferContactSignal(routed)
        if (sig) routed = routed.replace(/\s*$/, ` [signal:${sig}]`)
      }
      out.push(routed)
      continue
    }
    // Sentence-level: a signer named mid-paragraph gets its own routed line and
    // the original stays as context, so nothing is invented or lost.
    for (const sentence of bare.split(/(?<=[.!?])\s+/)) {
      const who = signerFromLine(sentence)
      if (who) {
        const source = (bare.match(/\[source:\s*[^\]]+\]/i) || [])[0] || ''
        out.push(`signer: ${who}${source ? ` ${source}` : ''}`); break
      }
    }
    if (/^(next action|follow-?ups?|action items?|todo):\s*/i.test(bare) ||
        /\b(next action|walk in with|follow up with)\b/i.test(bare)) {
      const next = bare.replace(/^(next action|follow-?ups?|action items?|todo):\s*/i, '').trim()
      out.push(`next: ${next}`)
      continue
    }
    if (/^(?:scope|proposed scope|out of scope):\s*/i.test(bare)) {
      out.push(`scope: ${bare}`)
      continue
    }
    if (/\b(?:we need|we want|customer asks?|customer asked|please|can you|could you)\b/i.test(bare)) {
      out.push(`ask: ${bare}`)
      continue
    }
    if (/\b(we (decided|agreed)|decided:|decision:|descope|agreed to|agreement was|freeze scope|freeze prompts)\b/i.test(bare)) {
      out.push(`decision: ${bare}`)
    } else if (/\b(open question|who signs|unclear who|unresolved)\b/i.test(bare)) {
      out.push(`risk: ${bare}`)
    } else if (/\b(risk|blocker|concern|at risk|worried|exposure|mitigation|no tested|no rollback)\b/i.test(bare)) {
      out.push(`risk: ${bare}`)
    } else if (/\b(shipped|delivered|deployed|merged PR|rolled out|went live)\b/i.test(bare)) {
      out.push(`delivery: ${bare}`)
    } else if (looksLikePersonLine(bare) ||
               /\b(gone quiet|champion|resistant|unresponsive|skipped|cooling|signal:)\b/i.test(bare)) {
      const sig = inferContactSignal(bare)
      out.push(sig ? `contact: ${bare} [signal:${sig}]` : `contact: ${bare}`)
    } else {
      out.push(bare)
    }
  }
  return out.join('\n') + (out.length ? '\n' : '')
}

// Kickoff English, not only "signer: Priya". "Helena signs off", "Anand Mehta
// has final say", "Finance controller (Helena) signs off" all have to fill
// success.md - that is the line Monday's RECORD reads.
const SIGNER_VERB = '(?:will\\s+sign(?:\\s+off)?|signs?(?:\\s+off)?|approves|has (?:the )?final say|can say yes|owns the decision|is the (?:sponsor|signer|decision[- ]maker))'
const SIGNER_NAME = '([A-Z][\\w.\'-]+(?:\\s+[A-Z][\\w.\'-]+){0,3})'
const NOT_A_PERSON = /^(The|This|That|It|We|They|She|He|Staging|Budget|Prod|Production|Nobody|Someone|Everyone|Finance|Legal|Security|Platform|Engineering)\b/
const ROLE_TOKEN = /\b(VP|SVP|EVP|CTO|CFO|COO|CEO|CISO|Eng|Engineer|Director|Lead|Head|Manager|Controller|Ops|Legal|Finance|Sponsor)\b/i

function looksLikePersonName(s) {
  const t = String(s || '').trim()
  if (!t || NOT_A_PERSON.test(t) || ROLE_TOKEN.test(t)) return false
  return /^[A-Z][\w.'-]+(?:\s+[A-Z][\w.'-]+){0,2}$/.test(t)
}

// A detected name never keeps a trailing period ("rests with Noor Abbasi.").
function signerFromLine(text) {
  return signerFromLineRaw(text).replace(/\.+$/, '').trim()
}
function signerFromLineRaw(text) {
  const t = String(text || '').replace(/^[-*+]\s+/, '').trim()
  if (!t || /\?|\b(?:not|nobody|unclear|maybe|might|whether|could|should|if|unless|pending|unconfirmed)\b/i.test(t)) return ''
  // A component/budget/release approver is not the engagement's acceptance
  // signer. Infer only a bare authority statement or explicit outcome/test
  // sign-off; leave other scope wording in the original note for agent review.
  // "VP Eng", "Finance controller", "Fleet Director": up to four words that
  // end in a role word, each one a role word or a capitalized qualifier.
  const roleWords = text => {
    const words = text.trim().split(/\s+/)
    const role = word => word.match(ROLE_TOKEN)?.[0] === word
    return words.length <= 4 && role(words[words.length - 1]) && words.every(word => role(word) || /^[A-Z][a-z]+$/.test(word))
  }
  const candidate = (match, who, rolePrefix = false) => {
    if (!match || !looksLikePersonName(who)) return ''
    const before = t.slice(0, match.index)
    const after = t.slice(match.index + match[0].length).replace(/\[source:[^\]]*\]/gi, '').trim()
    if (before.trim() && (!rolePrefix || !roleWords(before))) return ''
    // "signs off on the pilot result" / "will sign off on the rollout": a sign-off
    // on the work itself. A budget, contract or component approval is not.
    // A sign-off on the work itself names the signer: "signs off on the pilot
    // result", "will sign off on the rollout", "will sign off once the pilot
    // passes". A scoped approval ("on API compatibility", "... only") does not.
    // A place or audience after the work ("at the depot", "to the other
    // depots") does not narrow it to a component.
    const WORK = /^on\s+(?:the\s+|our\s+|this\s+)?(?:pilot|poc|proof of concept|project|engagement|rollout|roll-out|go-?live|launch|delivery|deliverables?|release|results?|outcomes?|work|migration)\b(?:\s+(?:result|results|outcome|outcomes|work|delivery|release|plan))?(?:\s+(?:at|in)\s+(?:the\s+)?(?:depots?|sites?|ports?|stores?|branch(?:es)?|plants?|warehouses?|regions?|teams?|offices?|yards?)\b)?[.!]?$/i
    // A final say on the work's acceptance (go-live, launch, acceptance, the
    // pilot result) is a sign-off. A final say on a release or a sub-item
    // ("rollout to the other depots") stays context: who-decides.md keeps
    // release authority apart from acceptance.
    if (/final say/i.test(match[0]) && /^on\s+(?:the\s+)?(?:go-?live|launch|acceptance|pilot(?:\s+results?)?|outcome)[.!]?$/i.test(after)) return who.trim()
    const signOffOn = /\bsign/i.test(match[0]) && !/\bonly\b/i.test(after) &&
      (WORK.test(after) || (/\bwill\b/i.test(match[0]) && /^(?:once|when|after)\s+(?:the\s+)?(?:pilot|poc|project|rollout|go-?live|launch|release|results?|tests?)\b/i.test(after)))
    if (!signOffOn && !/^(?:(?:on\s+)?(?:the\s+)?(?:acceptance tests?|(?:customer |delivered )?outcome))?[.!]?$/i.test(after)) return ''
    return who.trim()
  }
  // "X will approve the acceptance / the pilot result / the outcome", "it is
  // X's call", "the decision rests with X", "X owns the go/no-go". Approval
  // of a release, go-live or launch is release authority, not acceptance
  // (who-decides.md keeps them apart): it stays context. Any other scope
  // after them ("on rollout to the other depots") stays context too.
  const OBJ = '(?:the\\s+|our\\s+|this\\s+)?(?:acceptance|pilot\\s+(?:results?|outcomes?)|outcomes?|results?)'
  const NAME = '([A-Z][\\w.-]+(?:\\s+[A-Z][\\w.-]+){0,3})'
  const clean = t.replace(/\[source:[^\]]*\]/gi, '').trim()
  const scoped = new RegExp(`^(?:\\s+(?:on|for)\\s+${OBJ})?\\s*[.!]?$`, 'i')
  const forms = [
    // Case-sensitive: the name is the capitalized words, not what follows.
    [new RegExp(`^${NAME}\\s+will\\s+approve\\s+(.*)$`), new RegExp(`^\\s*${OBJ}\\s*[.!]?$`, 'i')],
    [new RegExp(`^[Ii]t(?:\\s+is|'s|\\u2019s)\\s+${NAME}(?:'s|\\u2019s)\\s+call\\b(.*)$`), scoped],
    [new RegExp(`^[Tt]he\\s+decision\\s+rests\\s+with\\s+${NAME}(.*)$`), scoped],
    [new RegExp(`^${NAME}\\s+owns\\s+the\\s+[Gg]o\\s*/\\s*[Nn]o-?[Gg]o(?:\\s+(?:decision|call))?(.*)$`), scoped],
  ]
  for (const [rx, tail] of forms) {
    const m = clean.match(rx)
    if (!m) continue
    const who = m[1].trim()
    if (!looksLikePersonName(who)) return ''
    return tail.test((m[2] || '').trim() ? ` ${(m[2] || '').trim()}` : '') ? who : ''
  }
  // "Priya (VP Eng) signs off" → Priya. "Finance controller (Helena) signs off" → Helena.
  const titled = t.match(new RegExp('\\b' + SIGNER_NAME + '\\s+\\(' + SIGNER_NAME + '\\)\\s+' + SIGNER_VERB + '\\b'))
  if (titled) {
    const before = titled[1].trim()
    const inside = titled[2].trim()
    if (looksLikePersonName(before) && roleWords(inside)) return candidate(titled, before)
    if (roleWords(before) && looksLikePersonName(inside)) return candidate(titled, inside)
    return ''
  }
  const paren = t.match(new RegExp('\\(' + SIGNER_NAME + '\\)\\s+' + SIGNER_VERB + '\\b'))
  if (paren && looksLikePersonName(paren[1])) return candidate(paren, paren[1], true)
  const named = t.match(new RegExp('\\b' + SIGNER_NAME + '\\s+' + SIGNER_VERB + '\\b'))
  if (!named) return ''
  const who = named[1].trim()
  return candidate(named, who)
}

// A signer name without its role suffix ("Odile Frank, Director of Ops",
// "Odile Frank - VP Ops", "Odile Frank (VP)") or source tag, lower-cased.
function signerNameKey(s) {
  return String(s || '').replace(/\s*\[source:[^\]]*\]/gi, '').replace(/\([^)]*\)/g, ' ')
    .split(/\s*,\s*|\s+[-\u2013\u2014]\s+/)[0].replace(/\s+/g, ' ').trim().toLowerCase()
}

// A signer field that names nobody: empty, or only placeholder words and
// punctuation ("unknown - ask", "TBD", "?", "pending"). A name with a note
// ("Priya Shah (pending confirmation)") is a name.
const SIGNER_PLACEHOLDER_RE = /\b(?:pending|unknown|tbd|tbc|tba|nobody|none|unassigned|unconfirmed|ask|to be (?:confirmed|decided|named)|not (?:yet )?(?:named|known))\b|\bn\/a\b/gi
function signerPlaceholder(value) {
  const t = String(value || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/\[source:[^\]]*\]/gi, ' ')
  return !t.replace(SIGNER_PLACEHOLDER_RE, ' ').replace(/[^\p{L}]/gu, '').length
}

function setSigner(eng, who) {
  ensureMemoryGit(eng)
  const p = path.join(eng, 'success.md')
  return withFileLock(p, () => {
    let md = readEng(eng, 'success.md')
    if (!md) md = '# Success definition\n\n'
    // [^\S\n], not \s: \s crosses newlines, so an empty field captured the next
    // line - and setSigner then read a filled field and filed the name as "also
    // named" under whatever heading followed.
    const line = /^\*\*Stakeholder who signs off:\*\*[^\S\n]*(.*)$/m
    const m = md.match(line)
    // A placeholder ("unknown - ask", "TBD", "?") names nobody: the first
    // signer replaces it, as the preview shows.
    if (m && signerPlaceholder(m[1])) {
      md = md.replace(line, `**Stakeholder who signs off:** ${who}`)
    } else if (m) {
      // Whole-name compare against the primary and every "also named" line under
      // it: "Sam" must not vanish inside "Samantha", and re-applying must not
      // stack duplicates.
      const start = md.indexOf(m[0]) + m[0].length
      const alsoNamed = []
      for (const l of md.slice(start).split('\n').slice(1)) {
        const a = l.match(/^- also named:\s*(.+)$/)
        if (!a) break
        alsoNamed.push(a[1])
      }
      const known = [m[1], ...alsoNamed].map(signerNameKey)
      if (known.includes(signerNameKey(who))) return false
      // A second, different name is a fact worth keeping next to the first, not
      // a silent overwrite - who signs is exactly the thing people argue about.
      const block = [m[0], ...alsoNamed.map(a => `- also named: ${a}`)].join('\n')
      md = md.replace(block, `${block}\n- also named: ${who}`)
    } else {
      md = md.replace(/\n*$/, `\n\n**Stakeholder who signs off:** ${who}\n`)
    }
    atomicWriteFile(p, md.endsWith('\n') ? md : md + '\n')
    return true
  })
}

const RECORD_FILE_RE = /^(?:evals|decisions|delivery|success|risks|context|runbook|handoff|stakeholders|terrain|assumptions|reality|brief|rollback|patterns|trust-profile)\.md$/i
// The date of the notes that set the next action, kept as a comment the
// readers drop: a later debrief of older notes must not move it back.
const NEXT_DATE_RE = /<!-- fde:next-date (\d{4}-\d{2}-\d{2}) -->/
function currentNextDate(eng) {
  const body = sectionBody(readEng(eng, 'context.md'), 'Next action', { lastNonEmpty: true }) || ''
  return (body.match(NEXT_DATE_RE) || [])[1] || ''
}
function setNextAction(eng, text, date = '') {
  ensureMemoryGit(eng)
  const bullet = `- ${stripControlChars(String(text).replace(/^[-*]\s+/, '').trim())}${date ? ` <!-- fde:next-date ${date} -->` : ''}`
  const p = path.join(eng, 'context.md')
  withFileLock(p, () => {
    let md = readEng(eng, 'context.md')
    if (!md) md = '# Engagement context\n\n'
    // Collapse duplicate ## Next action headings (skill-append trap) into one.
    md = stripAllSections(md, 'Next action')
    if (/^##\s+Current state\b/im.test(md)) {
      md = md.replace(
        /(^##\s+Current state\b[^\n]*\n)([\s\S]*?)(?=^##\s|\s*$)/im,
        (_, h, body) => `${h}${String(body).replace(/\n*$/, '\n')}\n## Next action\n\n${bullet}\n\n`
      )
    } else {
      md = md.replace(/\n*$/, `\n\n## Next action\n\n${bullet}\n`)
    }
    atomicWriteFile(p, md.endsWith('\n') ? md : md + '\n')
  })
}

function looksLikeBinaryNoise(text) {
  const s = String(text || '')
  if (!s) return false
  if (s.includes('\0')) return true
  const sample = s.slice(0, 8192)
  let ctrl = 0
  let replacement = 0
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i)
    if (c === 0xfffd) replacement++
    if (c === 9 || c === 10 || c === 13) continue
    if (c < 32 || (c >= 0x7f && c <= 0x9f)) ctrl++
  }
  if (!sample.length) return false
  // Mostly-control or high U+FFFD density = urandom / binary mistyped as text.
  return (ctrl / sample.length) > 0.05 || (replacement / sample.length) > 0.1
}

function readDebriefInput(args) {
  let input = ''
  if (args[0]) {
    const notesPath = args[0].replace(/^~/, HOME)
    let st
    try { st = fs.statSync(notesPath) } catch (_) { throw new Error(`cannot read ${args[0]}`) }
    if (st.size > DEBRIEF_MAX_BYTES) {
      throw new Error(`debrief refused: ${args[0]} is ${st.size} bytes (max ${DEBRIEF_MAX_BYTES}). Split the notes or paste the relevant section.`)
    }
    let buf
    try { buf = fs.readFileSync(notesPath) } catch (_) { throw new Error(`cannot read ${args[0]}`) }
    if (buf.includes(0) || looksLikeBinaryNoise(buf.toString('utf8'))) {
      throw new Error(`debrief refused: ${args[0]} looks binary or mostly non-printable. Paste text notes only.`)
    }
    input = buf.toString('utf8')
  } else {
    let buf
    try { buf = fs.readFileSync(0) } catch (_) { buf = Buffer.alloc(0) }
    if (Buffer.byteLength(buf) > DEBRIEF_MAX_BYTES) {
      throw new Error(`debrief refused: stdin is over ${DEBRIEF_MAX_BYTES} bytes. Split the notes.`)
    }
    if (buf.includes(0) || looksLikeBinaryNoise(buf.toString('utf8'))) {
      throw new Error('debrief refused: stdin looks binary or mostly non-printable. Paste text notes only.')
    }
    input = buf.toString('utf8')
  }
  return stripControlChars(input)
}

function previewLine(text, max = 240) {
  text = masking.mask(text)
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  return `${clipLine(t, max)}… (${t.length} chars)`
}

function writeProposal(eng, text, { replace = false, locked = false } = {}) {
  if (!locked && ownedDebriefLocks.has(path.join(eng, DEBRIEF_PROPOSE))) return writeProposal(eng, text, { replace, locked: true })
  if (!locked) return withFileLock(path.join(eng, DEBRIEF_PROPOSE), () => {
    ownedDebriefLocks.add(path.join(eng, DEBRIEF_PROPOSE))
    try { return writeProposal(eng, text, { replace, locked: true }) }
    finally { ownedDebriefLocks.delete(path.join(eng, DEBRIEF_PROPOSE)) }
  }, { soft: true })
  if (!debriefTransactionActive) return withDebriefRecords(eng, () => writeProposal(eng, text, { replace, locked: true }), [DEBRIEF_PROPOSE, DEBRIEF_PRIVATE, DEBRIEF_SEAL])
  const { clean: original, blocks } = splitPrivate(text, { sealDangling: true })
  const clean = masking.mask(original)
  const proposePath = path.join(eng, DEBRIEF_PROPOSE)
  const privatePath = path.join(eng, DEBRIEF_PRIVATE)
  if (fs.existsSync(proposePath) && !replace) {
    const existing = fs.readFileSync(proposePath, 'utf8')
    const existingPrivate = readSealedProposal(eng)
    if (existing !== clean || JSON.stringify(existingPrivate) !== JSON.stringify(blocks)) {
      throw new Error('pending proposal already exists. Review and apply it first, or explicitly replace it with fde debrief --smart <notes> --replace-proposal.')
    }
  }
  // Seal first. A refused or failed sidecar write must not leave behind a
  // proposal whose (private - redacted) marker has nothing left behind it.
  if (blocks.length) {
    const blocked = refuseSymlinkWrite(privatePath, { soft: true })
    if (blocked) throw new Error(blocked)
    withFileLock(privatePath, () => { atomicWriteFile(privatePath, sealedText(blocks), { mode: 0o600 }) })
    try { fs.chmodSync(privatePath, 0o600) } catch (_) {}
  } else {
    try { fs.unlinkSync(privatePath) } catch (_) {}
  }
  withFileLock(proposePath, () => { atomicWriteFile(proposePath, clean) })
  // Receipt, so apply knows how many blocks the human actually approved. Counting
  // (private - redacted) markers in the proposal instead would refuse forever on
  // notes that merely quote the wording - the CLI prints it, so it gets pasted back.
  withFileLock(path.join(eng, DEBRIEF_SEAL), () => {
    atomicWriteFile(path.join(eng, DEBRIEF_SEAL), `${blocks.length}\n`)
  })
  return { proposePath, clean, blocks }
}

function approvedStamp(text) {
  const m = String(text || '').match(/\[approved:\s*([^\]]+)\]/i)
  return m ? m[1].trim() : ''
}

function stripApprovedStamp(text) {
  return String(text || '').replace(/\s*\[approved:\s*[^\]]+\]/i, '').trim()
}

function proposedSigner(body) {
  // Unknown or tentative ownership is a note, never a fabricated sign-off.
  const sources = body.match(/\[source:[^\]]*\]/gi) || []
  const prose = body.replace(/\[source:[^\]]*\]/gi, '').trim()
  if (/\?|\b(?:maybe|might|whether|could|should|would|if|unless)\b/i.test(prose)) return ''
  // Check uncertainty before removing a suffix, then validate the actual
  // identity so "customer sponsor signs off" cannot become a named person.
  if (!require('./lib/value-ledger').acceptanceName(prose)) return ''
  const identity = prose.replace(/\s+signs?(?:\s+off)?\b.*$/i, '').trim()
  if (!require('./lib/value-ledger').acceptanceName(identity)) return ''
  return [identity, ...sources].join(' ')
}

// One screen a human can confirm in two minutes. The file-by-file routing
// still prints after this - agents edit prefixes; people read this.
// The ledger rows on record, keyed the way a replay compares them: same date,
// slice, bucket and text.
const ledgerRowKey = cs => cs.map(c => String(c || '').replace(/\\\|/g, '|').replace(/\s+/g, ' ').trim().toLowerCase()).join('|')
function recordedLedgerKeys(eng) {
  return new Set(parseValueLedger(eng, { decisions: false }).rows.map(r => ledgerRowKey([r.date, r.slice, r.bucket, r.promised, r.measured, r.accepted, r.evidence, r.rollback])))
}
// How an incoming delivery row meets the current row for its slice and
// bucket. Notes with no date of their own (no --date, no date line) cannot say
// they are newer: over a dated current row, the row is history, dated as the
// current row and placed before it. A dated row that would make an accepted
// current row pending or unmeasured is named in the preview.
function deliveryRowPlan(eng, cells, { ownDate, date, rows }) {
  const key = x => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase()
  const ledgerRows = rows || parseValueLedger(eng, { decisions: false }).rows
  const same = ledgerRows.filter(r => key(r.slice) === key(cells[0]) && key(r.bucket) === key(cells[1]))
  const current = same[same.length - 1] || null
  const isoOf = r => (String((r && r.date) || '').match(/\d{4}-\d{2}-\d{2}/) || [''])[0]
  const currentDate = isoOf(current)
  const plan = { same, current, currentDate, isoOf, history: false, replacesAccepted: '' }
  if (!current) return plan
  if (undatedInputPolicy('delivery', { date: ownDate ? (date || 'dated') : '', currentDate }) === 'history') {
    plan.history = true
    plan.historyKey = ledgerRowKey([currentDate, ...cells])
    plan.before = ledgerRowKey([current.date, current.slice, current.bucket, current.promised, current.measured, current.accepted, current.evidence, current.rollback])
    return plan
  }
  // With an Acceptance status column, judge the row with the status the
  // writer fills; a blank (unclear) status is not accepted.
  const incoming = valueState({ measured: cells[3] || '', accepted: cells[4] || '', evidence: cells[5] || '', acceptanceStatus: current.acceptanceStatus === undefined ? undefined : ledgerStatusFor(cells) })
  if (current.state === 'accepted' && incoming !== 'accepted' && (!currentDate || date >= currentDate)) plan.replacesAccepted = currentDate || 'undated'
  return plan
}
const UNDATED_HISTORY_NOTE = 'undated notes: row kept as history; pass --date to record it as current'

// One undated-input rule for every debrief and ingest route: an entry is
// dated only by --date or by a date the shared parser reads in the notes (a
// heading, a `date:` line, the first line, or a leading date on its own line).
// Debrief and ingest never use today's date. With no such date:
// - a ledger row, a signal or the next action over a dated current one is
//   kept as history, before the current entry ('history');
// - anything else is written as "[undated]" ('undated'), the first signal of
//   a new person and the first ledger row of a slice too.
// Direct CLI writers (fde log decision ...) may use today: the FDE types them live.
const UNDATED_HISTORY_KINDS = new Set(['delivery', 'signal', 'next'])
function undatedInputPolicy(kind, { date = '', currentDate = '' } = {}) {
  if (date) return 'dated'
  if (UNDATED_HISTORY_KINDS.has(kind) && currentDate) return 'history'
  return 'undated'
}
const undatedKindNote = kind => `undated notes: ${kind} kept undated; pass --date to date it`

function printDebriefReview(text, eng, { meetingDate = '', allowReplay = false } = {}) {
  text = masking.restore(text)
  // A ledger row already on record is skipped on apply, so the review says so.
  const ownDate = Boolean(meetingDate || meetingDateFromNotes(text).date)
  const rowDate = meetingDate || meetingDateFromNotes(text).date || new Date().toISOString().slice(0, 10)
  const ledgerNow = eng ? parseValueLedger(eng, { decisions: false }).rows : []
  const undatedKeys = eng && ownDate ? undatedHistoryKeys(eng) : new Set()
  const ledgerKeys = eng && !allowReplay ? recordedLedgerKeys(eng) : new Set()
  const skipped = []
  const repeats = repeatedDebriefStatements(eng, text, { dated: ownDate })
  if (repeats.length) {
    const live = repeats.length - repeats.retired.length
    console.log(`REPLAY WARNING: ${repeats.length} source-backed statement(s) already recorded. Review newer facts and next action.${live ? ' Applying the repeats again requires --allow-replay, or remove them from the proposal.' : ''}${repeats.retired.length ? ' A retired risk is skipped on apply; --allow-replay reopens it.' : ''}`)
    for (const r of repeats) console.log(`  - ${clipLine(masking.mask(r), 120)}${repeats.retired.includes(r) ? ' (retired risk)' : ''}`)
    console.log('')
  }
  const buckets = { decided: [], asked: [], scope: [], delivery: [], open: [], next: [], signer: [] }
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim().replace(/^[-*+]\s+/, '')
    if (!line) continue
    // "Asked:" and "Asks:" are stated asks too, as the notes write them.
    const m = line.replace(/^(?:\*\*|__)?(asked|asks)(?:\*\*|__)?:(?:\*\*|__)?/i, 'ask:').match(/^(decision|risk|delivery|contact|next|signer|ask|scope):\s*(.+)$/i)
    if (!m) continue
    const type = m[1].toLowerCase()
    const body = m[2]
    if (type === 'decision') {
      const who = approvedStamp(body)
      const core = previewLine(stripApprovedStamp(body), 90)
      buckets.decided.push(!hasSource(body) ? `${core}  (CLAIM - source missing; unconfirmed)` : who ? `${core}  (approved ${who}; source recorded)` : `${core}  (unconfirmed; source recorded)`)
    } else if (type === 'ask') {
      buckets.asked.push(previewLine(body, 100))
    } else if (type === 'scope') {
      buckets.scope.push(previewLine(body, 100))
    } else if (type === 'delivery') {
      let replay = false, note = ''
      if (body.includes('|')) {
        try {
          const cells = deliveryCells(body)
          const plan = deliveryRowPlan(eng, cells, { ownDate, date: rowDate, rows: ledgerNow })
          const k = plan.history ? plan.historyKey : ledgerRowKey([rowDate, ...cells])
          replay = ledgerKeys.has(k) && !(ownDate && undatedKeys.has(k))
          if (plan.history) note = `  (${UNDATED_HISTORY_NOTE})`
          else if (plan.replacesAccepted) note = `  (replaces accepted row (${plan.replacesAccepted}))`
        } catch (_) {}
      }
      if (replay) skipped.push(`${previewLine(body, 100)}  (already in the value ledger)`)
      else buckets.delivery.push(`${previewLine(body, 100)}${note}`)
    } else if (type === 'risk') {
      buckets.open.push(previewLine(body, 100))
    } else if (type === 'next') {
      buckets.next.push(previewLine(body, 100))
    } else if (type === 'signer') {
      if (proposedSigner(body)) buckets.signer.push(previewLine(body, 80))
      else buckets.open.push(`signer authority missing or uncertain: ${previewLine(body, 80)}`)
    }
  }
  console.log('REVIEW (one screen - confirm once, then apply)\n')
  console.log('PENDING UPDATE - not yet saved. Review these proposed changes:\n')
  const order = [
    ['decided', buckets.decided],
    ['stated asks', buckets.asked],
    ['proposed scope', buckets.scope],
    ['reported delivery (not customer acceptance)', buckets.delivery],
    ['open', buckets.open],
    ['next action', buckets.next],
    ['named signer (authority, not approval)', buckets.signer],
  ]
  let any = false
  for (const [label, items] of order) {
    if (!items.length) {
      if (['stated asks', 'proposed scope', 'next action', 'named signer (authority, not approval)'].includes(label)) console.log(`  ${label}: not detected - review the notes`)
      continue
    }
    any = true
    console.log(`  ${label}:`)
    for (const item of items.slice(0, 5)) console.log(`    - ${item}`)
    if (items.length > 5) console.log(`    - ${items.length - 5} more omitted here; review the full proposal before applying.`)
  }
  if (!any) console.log('  (nothing prefixed yet - edit .debrief-propose, then apply)')
  if (skipped.length) {
    console.log(`  skipped on apply (already in the record; --allow-replay adds ${skipped.length === 1 ? 'it' : 'them'} again):`)
    for (const item of skipped.slice(0, 5)) console.log(`    - ${item}`)
    if (skipped.length > 5) console.log(`    - ${skipped.length - 5} more`)
  }
  const recorded = eng ? parseValueLedger(eng, { decisions: false }).rows : []
  const measured = recorded.some(row => row.state !== 'unmeasured')
  const evidenced = recorded.some(row => !row.evidenceMissing)
  const accepted = recorded.some(row => row.state === 'accepted')
  console.log('\nSAVED RECORD - before this update; pending changes above are not included:')
  if (!recorded.length) {
    console.log('  No delivery results saved yet. Review the proposed delivery above before applying.')
  } else {
    console.log(`  - result: ${measured ? 'recorded; check its scope in the value ledger' : 'not yet recorded'}`)
    console.log(`  - evidence: ${evidenced ? 'recorded; review its source' : 'not yet recorded'}`)
    console.log(`  - customer approval: ${accepted ? 'recorded for a prior result; not this proposal' : 'not yet recorded'}`)
  }
  console.log('  Saving this update confirms your record, not customer acceptance.\n')
}

function latestDatedDecision(md) {
  let latest = { date: '', line: '' }
  for (const raw of String(md || '').split('\n')) {
    const t = raw.trim()
    const m = t.match(/^[-*]\s*\[(\d{4}-\d{2}-\d{2})\]/)
    if (!m) continue
    if (m[1] >= latest.date) latest = { date: m[1], line: t }
  }
  return latest
}

function formatDecisionRecord(line) {
  const raw = String(line || '').trim().replace(/^[-*]\s*/, '')
  const who = approvedStamp(raw)
  const core = stripApprovedStamp(raw)
  const stamp = !hasSource(raw) ? '(CLAIM - source missing)' : who ? `(approved ${who}; source recorded)` : '(unconfirmed; source recorded)'
  return `${stamp} ${previewLine(core, 110)}`
}

function changeReviewIssues(eng) {
  const issues = []
  const del = latestDeliveryEntry(readClean(eng, 'delivery.md'))
  const dec = latestDatedDecision(readClean(eng, 'decisions.md'))
  const delHash = del.line
    ? gitLogHash(eng, ['-S', del.line, '--', 'delivery.md'])
    : ''
  if (del.date && dec.date && dec.date > del.date && delHash) {
    issues.push(
      'a decision landed after the last delivery line - review whether what you are shipping still matches'
    )
  }
  if (claimedValueRows(eng).claimed && delHash) {
    const sigHash = gitLogHash(eng, ['-GStakeholder who signs off|also named:', '--', 'success.md'])
    if (sigHash && gitIsAncestor(eng, delHash, sigHash)) {
      issues.push(
        'the signer line changed while a measured number is still unaccepted - pending acceptance may need a new yes'
      )
    }
  }
  return issues
}

function readSealCount(eng) {
  try {
    const n = parseInt(fs.readFileSync(path.join(eng, DEBRIEF_SEAL), 'utf8').trim(), 10)
    return Number.isInteger(n) && n >= 0 ? n : null
  } catch (_) { return null }
}

function readSealedProposal(eng) {
  try {
    return splitPrivate(stripControlChars(fs.readFileSync(path.join(eng, DEBRIEF_PRIVATE), 'utf8'))).blocks
  } catch (_) { return [] }
}

// A debrief touches several records. Acquire every cooperating writer's lock
// before the first append, and restore snapshots if an ordinary write fails.
// This is not a power-loss transaction; no history is deleted or reset.
// After a successful debrief, the undo record holds each changed record file as it was
// before, plus a hash of what the debrief wrote. Undo restores a file only while it still
// holds exactly what the debrief wrote, so a later edit is never overwritten.
// fde log eval and fde log drill write these; undo restores the snapshot.
const RECEIPT_UNDO_FILES = ['evals.md', 'runbook.md']
const DEBRIEF_UNDO_FILES = ['decisions.md', 'risks.md', 'delivery.md', 'stakeholders.md', 'success.md', 'context.md', SIGNAL_LEDGER]
function recordDebriefUndo(eng, snapshots) {
  const files = undoRecordFrom(eng, snapshots, DEBRIEF_UNDO_FILES)
  if (Object.keys(files).length) pushUndo(eng, { files, label: 'debrief', at: new Date().toISOString() }, { locked: true })
}

function withDebriefRecords(eng, apply, files = ['decisions.md', 'risks.md', 'delivery.md', 'stakeholders.md',
  'success.md', 'context.md', SIGNAL_LEDGER, LAST_WRITE, DEBRIEF_PROPOSE, DEBRIEF_PRIVATE, DEBRIEF_SEAL], { undoable = false } = {}) {
  files = files.slice().sort()
  const snapshots = new Map()
  function lockAt(index) {
    if (index < files.length) {
      const target = path.join(eng, files[index])
      if (ownedDebriefLocks.has(target)) return lockAt(index + 1)
      return withFileLock(target, () => {
        ownedDebriefLocks.add(target)
        try { return lockAt(index + 1) } finally { ownedDebriefLocks.delete(target) }
      }, { soft: true })
    }
    for (const file of files) {
      const target = path.join(eng, file)
      const blocked = refuseSymlinkWrite(target, { soft: true })
      if (blocked) throw new Error(blocked)
      snapshots.set(target, fs.existsSync(target) ? { bytes: fs.readFileSync(target), mode: fs.statSync(target).mode & 0o777 } : null)
    }
    debriefTransactionActive = true
    try {
      const result = apply()
      if (undoable) recordDebriefUndo(eng, snapshots)
      return result
    } catch (error) {
      const failed = []
      for (const [target, previous] of snapshots) {
        try {
          if (previous) atomicWriteFile(target, previous.bytes, { mode: previous.mode, soft: true })
          else if (fs.existsSync(target)) fs.unlinkSync(target)
        } catch (_) { failed.push(path.basename(target)) }
      }
      if (failed.length) throw new Error(`${error.message}; recovery could not restore ${failed.join(', ')}. Inspect these records and the pending proposal before retrying.`)
      const recovery = snapshots.get(path.join(eng, DEBRIEF_PROPOSE))
        ? 'The proposal is retained; inspect it with fde debrief --review before retrying.'
        : 'No pending proposal was retained; review your input before retrying.'
      throw new Error(`${error.message}; no record changes kept. ${recovery}`)
    } finally { debriefTransactionActive = false }
  }
  return lockAt(0)
}

// Limit model-facing review output while preserving the full editable proposal.
function boundedDebriefPreview(eng, render, { proposal = true, maxBytes = 12000 } = {}) {
  const original = console.log, originalError = console.error
  let bytes = 0, omitted = 0
  const bounded = output => (...args) => {
    const line = args.join(' ') + '\n'
    const size = Buffer.byteLength(line)
    if (bytes + size > maxBytes) { omitted++; return }
    bytes += size; output(...args)
  }
  console.log = bounded(original)
  console.error = bounded(originalError)
  let result
  try { result = render() } finally { console.log = original; console.error = originalError }
  if (omitted) console.log(proposal
    ? `\n${omitted} preview lines omitted. Review the complete proposal at ${path.join(eng, DEBRIEF_PROPOSE)} before applying.`
    : `\n${omitted} preview lines omitted. Review the full input notes before applying.`)
  return result
}

function deliveryCells(text) {
  const cells = text.split('|').map(s => s.trim())
  if (cells.length !== 7) throw new Error('delivery needs exactly 7 fields: Slice | Bucket | Promised | Measured | Accepted by | Evidence | Rollback. Use pending for unknowns; omit pipes for a narrative note.')
  // A [source: ...] typed at the end of the row belongs with the evidence, not the rollback.
  const src = cells[6].match(/\s*(\[source:[^\]]+\])\s*$/i)
  if (src) { cells[6] = cells[6].slice(0, src.index).trim() || 'pending'; cells[5] = `${cells[5] && cells[5] !== '-' ? cells[5] + ' ' : ''}${src[1]}` }
  return cells
}

// Exact sourced statement replay only; a shared source may contain new facts.
// Do not silently deduplicate: the engineer decides whether a repeated event is intended.
const normalizeStatement = value => value.replace(/\s*\|\s*/g, '|').replace(/\s+/g, ' ').trim()
function recordStatementSet(eng, file) {
  return new Set(String(readClean(eng, file) || '').split('\n').map(line => {
    if (/^\s*\|/.test(line)) return normalizeStatement(line.trim().replace(/^\|\s*(?:\d{4}-\d{2}-\d{2}|undated)\s*\|/, '').replace(/\|\s*$/, ''))
    return normalizeStatement(line.replace(/^\s*[-*+]\s+/, '').replace(/^(?:\[(?:\d{4}-\d{2}-\d{2}|undated|@[^\]]+|signal:[^\]]+)\]\s*)+/, ''))
  }))
}
// "color|statement" for each record line; color is '' when the line has no
// [signal:x] token. Used so only an exact repeat (same text, same color) skips.
// The redacted lines of a record file. With dated input, lines the undated
// rule kept as history are left out: a dated copy of one is the update itself.
// The mark is a comment, so only the raw file shows which lines carry it.
// An "[undated]" entry is left out the same way: a dated copy dates it.
const UNDATED_ENTRY_RE = /^\s*[-*+]\s*\[undated\]/
// Decisions recorded without a meeting date, in file order. They are real
// records with no place in date order, so readers list them apart, marked.
function undatedDecisions(md) {
  return String(md || '').split('\n').map((l, i) => ({ date: '', text: l.trim(), line: i + 1 })).filter(d => UNDATED_ENTRY_RE.test(d.text))
}
function recordLinesFor(eng, file, { dated = false } = {}) {
  const all = String(readClean(eng, file) || '').split('\n')
  if (!dated) return all
  const lines = all.filter(l => !UNDATED_ENTRY_RE.test(l))
  const marked = new Set(String(readEng(eng, file) || '').split('\n').filter(l => l.includes(UNDATED_HISTORY_MARK)).map(l => stripControlChars(l.replace(UNDATED_HISTORY_MARK, '')).trim()))
  return marked.size ? lines.filter(l => !marked.has(l.trim())) : lines
}
function recordSignalStatementSet(eng, file, { bare = false, dated = false } = {}) {
  return new Set(recordLinesFor(eng, file, { dated }).map(line => {
    const sig = ((line.match(/\[signal:(red|amber|green|left)\]/i) || [])[1] || '').toLowerCase()
    const text = line.replace(/^\s*[-*+]\s+/, '').replace(/^(?:\[(?:\d{4}-\d{2}-\d{2}|undated|@[^\]]+|signal:[^\]]+)\]\s*)+/, '')
    return `${sig}|${bare ? bareStatement(text) : normalizeStatement(text)}`
  }))
}
// A signal line is a replay only when the record holds the same words, color
// and date, and no other color for that person came in after it. A new date
// is a new observation.
function signalReplayed(eng, file, date, sig, plain, { dated = false } = {}) {
  const want = bareStatement(plain)
  const lines = recordLinesFor(eng, file, { dated })
  const parsed = lines.map(line => {
    const sm = line.match(/\[signal:(red|amber|green|left)\]/i)
    if (!sm) return null
    const text = line.replace(/^\s*[-*+]\s+/, '').replace(/^(?:\[(?:\d{4}-\d{2}-\d{2}|undated|@[^\]]+|signal:[^\]]+)\]\s*)+/, '')
    return { date: (line.match(/\[(\d{4}-\d{2}-\d{2})\]/) || [])[1] || '', sig: sm[1].toLowerCase(), bare: bareStatement(text), who: signalFullKey(text.replace(/\[source:[^\]]*\]/gi, '')) }
  })
  for (let i = 0; i < parsed.length; i++) {
    const p = parsed[i]
    if (!p || p.sig !== sig || p.bare !== want || p.date !== date) continue
    if (!parsed.slice(i + 1).some(q => q && q.who === p.who && q.sig !== sig)) return true
  }
  return false
}
// The statement without its [source: ...] tag: an unsourced replay of a line
// that gained a source in review is the same statement.
const bareStatement = value => normalizeStatement(String(value).replace(/\[source:[^\]]*\]/gi, ' '))
// The text of each line under ## Retired in risks.md, without the retire stamp,
// the original date/author tokens, and the reason/owner/source tags.
function retiredRiskSet(eng) {
  const md = String(readClean(eng, 'risks.md') || '')
  const at = md.search(/^#{1,6}\s+Retired\b/im)
  if (at < 0) return new Set()
  const out = new Set()
  for (const line of md.slice(at).split('\n').slice(1)) {
    if (/^#{1,6}\s/.test(line.trim())) break
    if (!/^\s*[-*+]\s+/.test(line)) continue
    const key = retiredRiskKey(line)
    if (key) out.add(key)
  }
  return out
}
// The full person name a signal line is about, lower case, or ''.
function signalPersonName(text) {
  return String(personFromSignalText(String(text || '').replace(/\[source:[^\]]*\]/gi, '')) || '').replace(/\s+/g, ' ').trim().toLowerCase()
}
// Same person only on the full name. A bare first name counts only when exactly
// one known full name starts with it; two people who share a first name never
// collide, so neither one's signal is dropped.
function sameSignalPerson(a, b, history) {
  if (!a || !b) return false
  if (a === b) return true
  const [short, full] = a.split(' ').length === 1 ? [a, b] : b.split(' ').length === 1 ? [b, a] : [null, null]
  if (!short || full.split(' ')[0] !== short) return false
  const fulls = new Set(history.map(h => signalPersonName(h.text)).filter(n => n.includes(' ') && n.split(' ')[0] === short))
  fulls.add(full)
  return fulls.size === 1
}
// One normal form for a risk statement, open or retired: no bullet, no leading
// date, author, signal or (retired) tokens, no reason/owner/source tags.
function retiredRiskKey(text) {
  return normalizeStatement(String(text || '').replace(/^\s*[-*+]\s+/, '')
    .replace(/^(?:(?:\[(?:\d{4}-\d{2}-\d{2}|undated|@[^\]]+|signal:[^\]]+)\]|\(retired\))\s*)+/i, '')
    .replace(/\s*\[(?:reason|owner|source):[^\]]*\]/gi, ''))
}

// The earlier next actions a replay could restore: the "Also raised as next"
// lines, and the body of ## Next action in each earlier version of context.md.
// Plain notes and debrief bullets are not next actions and are not read.
function nextActionBodies(md) {
  return [...String(md || '').matchAll(/^##\s+Next action\b[^\n]*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/gm)]
    .map(m => m[1].split('\n').map(l => l.trim().replace(/^[-*+]\s+/, '')).find(Boolean) || '')
}
function earlierNextActions(eng) {
  const out = new Set()
  const add = l => { const t = normalizeStatement(String(l)); if (t) out.add(t) }
  for (const l of String(readClean(eng, 'context.md') || '').split('\n')) {
    const m = l.match(/^\s*[-*+]\s+Also raised as next:\s*(.+)$/i)
    if (m) add(m[1])
  }
  try {
    // One git call: full-context diffs rebuild each version of the file, old
    // side and new side, so each version is read section by section.
    // Oldest first: an `undo` commit takes back the next action that the undone
    // write introduced, so a re-apply after fde log --undo is not a replay.
    const log = execFileSync('git', ['log', '--reverse', '-p', '-U100000', '--format=%x00%s', '--', 'context.md'], {
      cwd: eng, encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024,
    })
    let inHunk = false, before = [], after = [], subject = ''
    // The saved date comment is not part of the action: strip it on both sides.
    const plain = lines => lines.join('\n').replace(/\s*<!-- fde:next-date \d{4}-\d{2}-\d{2} -->/g, '')
    const flush = () => {
      const was = nextActionBodies(plain(before)).map(normalizeStatement)
      const now = new Set(nextActionBodies(plain(after)).map(normalizeStatement))
      if (/^undo\b/i.test(subject)) { for (const b of was) if (!now.has(b)) out.delete(b) }
      else for (const b of [...was, ...now]) add(b)
      before = []; after = []
    }
    for (const l of log.split('\n')) {
      if (l.startsWith('\0')) { flush(); inHunk = false; subject = l.slice(1); continue }
      if (l.startsWith('diff --git ')) { flush(); inHunk = false; continue }
      if (l.startsWith('@@')) { flush(); inHunk = true; continue }
      if (!inHunk || l.startsWith('\\')) continue
      const mark = l[0], text = l.slice(1)
      if (mark === ' ') { before.push(text); after.push(text) }
      else if (mark === '-') before.push(text)
      else if (mark === '+') after.push(text)
    }
    flush()
  } catch (_) {}
  return out
}

function repeatedDebriefStatements(eng, input, { dated = false } = {}) {
  const repeats = [], retired = [], keys = []
  const records = new Map()
  const normalize = normalizeStatement
  for (const raw of splitPrivate(input, { sealDangling: true }).clean.split('\n')) {
    const match = raw.trim().replace(/^[-*+]\s+/, '').match(/^(decision|risk|delivery|contact):\s*(.+)$/i)
    if (!match || !/\[source:[^\]]+\]/i.test(match[2])) continue
    const body = match[2].trim()
    const file = LOG_FILES[match[1].toLowerCase()]
    if (!records.has(file)) {
      // Dated notes may record, as current, a row that undated notes kept as
      // history: that history row is not a replay source.
      const statementOf = line => {
        if (/^\s*\|/.test(line)) return normalize(line.trim().replace(/^\|\s*(?:\d{4}-\d{2}-\d{2}|undated)\s*\|/, '').replace(/\|\s*$/, ''))
        return normalize(line.replace(/^\s*[-*+]\s+/, '').replace(/^(?:\[(?:\d{4}-\d{2}-\d{2}|undated|@[^\]]+|signal:[^\]]+)\]\s*)+/, ''))
      }
      const set = new Set(recordLinesFor(eng, file, { dated }).map(statementOf))
      // The mark is a comment, so only the raw file shows it.
      if (dated) for (const line of String(readEng(eng, file) || '').split('\n')) if (line.includes(UNDATED_HISTORY_MARK)) set.delete(statementOf(line.replace(UNDATED_HISTORY_MARK, '')))
      records.set(file, set)
    }
    const key = `${match[1].toLowerCase()}|${normalize(body)}`
    if (records.get(file).has(normalize(body))) { repeats.push(body); keys.push(key); continue }
    // A line with a [signal:x] tag is stored with the tag in front: compare the
    // text and the color together, so the same sourced contact is a repeat and
    // a new color on the same words is news.
    const sig = ((body.match(/\[signal:(red|amber|green|left)\]/i) || [])[1] || '').toLowerCase()
    if (sig) {
      if (!records.has(`${file}#signal`)) records.set(`${file}#signal`, recordSignalStatementSet(eng, file, { dated }))
      if (records.get(`${file}#signal`).has(`${sig}|${normalize(body.replace(/\[signal:(red|amber|green|left)\]/i, ' '))}`)) { repeats.push(body); keys.push(key); continue }
    }
    // A retired risk is recorded too: the replay must not reopen it.
    if (file === 'risks.md') {
      if (!records.has('risks.md#retired')) records.set('risks.md#retired', retiredRiskSet(eng))
      if (records.get('risks.md#retired').has(retiredRiskKey(body.replace(/\[signal:(red|amber|green|left)\]/i, '')))) { repeats.push(body); retired.push(body); keys.push(key) }
    }
  }
  repeats.retired = retired
  // route|statement for each repeat: a decision already recorded says nothing
  // about a new risk with the same words.
  repeats.keys = keys
  return repeats
}

// A smart proposal drops risk lines that match a retired risk: the apply skips
// them anyway, and keeping them would only force --allow-replay. The dropped
// lines are listed in the REPLAY WARNING.
function dropRetiredRiskLines(eng, text, { dated = false } = {}) {
  const set = retiredRiskSet(eng)
  const original = String(text || '').split('\n')
  const publicAt = publicLinePositions(text)
  const clean = splitPrivate(text, { sealDangling: true }).clean
  // Source-backed statements already in the record: an apply would refuse the
  // whole update over them, so they leave the proposal too.
  const repeated = new Set(repeatedDebriefStatements(eng, clean, { dated }).keys)
  const risky = new Map()
  original.forEach((l, i) => {
    if (!publicAt.has(i) || l.includes(PRIVATE_MARKER) || /<\s*\/?\s*private\b|<!--|-->/i.test(l)) return
    const m = l.trim().replace(/^[-*+]\s+/, '').match(/^(decision|risk|delivery|contact):\s*(.+)$/i)
    if (!m) return
    const retired = /^risk$/i.test(m[1]) && set.has(retiredRiskKey(m[2].replace(/\[signal:(red|amber|green|left)\]/i, '').trim()))
    const repeat = repeated.has(`${m[1].toLowerCase()}|${normalizeStatement(m[2].trim())}`)
    if (retired || repeat) risky.set(i, retired ? 'retired' : 'repeat')
  })
  const dropped = [], repeats = []
  const kept = original.filter((l, i) => {
    if (!risky.has(i)) return true
    const body = l.trim().replace(/^[-*+]\s+/, '').replace(/^(?:decision|risk|delivery|contact):\s*/i, '')
    ;(risky.get(i) === 'retired' ? dropped : repeats).push(body)
    return false
  })
  return { text: kept.join('\n'), dropped, repeats }
}
// Line positions that the redaction parser keeps public. splitPrivate runs on
// the original text, unchanged; its comment spans and sealed blocks are mapped
// back to line positions. A line that overlaps a comment or a private block, or
// that the control-character strip changes, is not public.
function publicLinePositions(text) {
  const raw = String(text || '')
  const s0 = stripControlChars(raw)
  const lines0 = s0.split('\n'), rawLines = raw.split('\n')
  if (lines0.length !== rawLines.length) return new Set()
  const spans = []
  const kept = []
  let cursor = 0
  for (const m of s0.matchAll(/<!--[\s\S]*?-->/g)) {
    for (let i = cursor; i < m.index; i++) kept.push(i)
    spans.push([m.index, m.index + m[0].length])
    cursor = m.index + m[0].length
  }
  for (let i = cursor; i < s0.length; i++) kept.push(i)
  let cf = kept.map(i => s0[i]).join('')
  const dangling = cf.indexOf('<!--')
  if (dangling !== -1) { spans.push([kept[dangling], s0.length]); cf = cf.slice(0, dangling) }
  let from = 0
  for (const block of splitPrivate(raw, { sealDangling: true }).blocks) {
    const at = cf.indexOf(block, from)
    if (at === -1 || !block.length) return new Set()
    spans.push([kept[at], kept[at + block.length - 1] + 1])
    from = at + block.length
  }
  const out = new Set()
  let offset = 0
  lines0.forEach((line, i) => {
    const a = offset, b = offset + line.length
    offset = b + 1
    if (rawLines[i] !== line) return
    if (spans.some(([x, y]) => x < Math.max(b, a + 1) && y > a)) return
    out.add(i)
  })
  return out
}

function printDroppedRetired(dropped, repeats = []) {
  if (dropped.length) {
    console.log(`REPLAY WARNING: ${dropped.length} risk line(s) match a retired risk and were left out of the proposal (--allow-replay on the notes reopens them):`)
    for (const d of dropped) console.log(`  - ${clipLine(masking.mask(d), 120)}`)
    console.log('')
  }
  if (repeats.length) {
    console.log(`REPLAY WARNING: ${repeats.length} source-backed line(s) already in the record were left out of the proposal, so apply writes only the new lines (--allow-replay on the notes keeps them):`)
    for (const d of repeats) console.log(`  - ${clipLine(masking.mask(d), 120)}`)
    console.log('')
  }
}

function isIsoDate(text) {
  const s = String(text || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

// The meeting date the notes state about themselves: front matter `date:`, or a
// first line `date: YYYY-MM-DD` or a heading such as `# Kickoff 2026-12-10`.
// Dates inside routed lines or [source: ...] tags are never used. A future
// date is not a meeting that happened, so it is ignored. `strip` is the text
// to drop before routing (front matter or the date: line - metadata, not notes).
// A meeting date read from a <private> block may decide how entries are
// dated, but it never reaches the terminal: from the moment it is read, every
// write to stdout and stderr shows it as "(date from private notes)".
const redactedDates = new Set()
function redactPrivateDate(date) {
  if (redactedDates.has(date)) return
  redactedDates.add(date)
  if (redactedDates.size > 1) return
  const label = '(date from private notes)'
  const scrub = text => { let t = text; for (const d of redactedDates) t = t.split(d).join(label); return t }
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream)
    stream.write = (chunk, ...rest) => write(typeof chunk === 'string' ? scrub(chunk) : Buffer.isBuffer(chunk) ? Buffer.from(scrub(chunk.toString('utf8'))) : chunk, ...rest)
  }
}
function meetingDateFromNotes(text) {
  const s = String(text || '').replace(/\r\n/g, '\n')
  const today = new Date().toISOString().slice(0, 10)
  const ok = d => isIsoDate(d) && d <= today
  const front = s.match(/^---\n([\s\S]*?)\n---\n/)
  if (front) {
    const d = (front[1].match(/^date:\s*(\d{4}-\d{2}-\d{2})\s*$/mi) || [])[1]
    // A private or comment marker inside the front matter may open a block that
    // continues past it: removing the front matter would cut the opener off and
    // publish the rest. Keep it in place; splitPrivate seals the block.
    PRIVATE_TAG.lastIndex = 0
    const crossing = PRIVATE_TAG.test(front[0]) || /<!--|-->/.test(front[0]) || front[0].includes(PRIVATE_MARKER)
    PRIVATE_TAG.lastIndex = 0
    // A date inside a <private> block does not date the entries: the notes
    // are undated. It is never shown either: output redacts it.
    const shown = ok(d) && new RegExp(`^date:\\s*${d}\\s*$`, 'mi').test(splitPrivate(front[1], { sealDangling: true }).clean)
    if (ok(d) && !shown) { redactPrivateDate(d); return { date: '', strip: crossing ? '' : front[0], private: true } }
    return ok(d) ? { date: d, strip: crossing ? '' : front[0] } : { date: '', strip: '' }
  }
  // Only clean text is read for metadata: a date inside <private> never counts.
  const clean = splitPrivate(s, { sealDangling: true }).clean
  const ROUTED = /^(?:[-*+]\s+)?(?:\*\*)?(?:decision|risk|delivery|contact|next|signer)\b(?:\*\*)?:/i
  // A `date:` line anywhere before the first routed line, such as under a
  // `# Steering call` heading. Stop at a comment or private marker: text inside
  // one is never read for metadata.
  for (const raw of s.split('\n')) {
    const t = raw.trim()
    if (/<!--|<\s*\/?\s*private\b/i.test(t) || t.includes(PRIVATE_MARKER)) break
    if (ROUTED.test(t)) break
    // The same date forms the gates read: 2026-11-17, 17 Nov 2026, Nov 17, 2026.
    const dl = t.match(/^date:\s*(.+)$/i)
    if (!dl) continue
    const amb = ambiguousDate(dl[1])
    if (amb) return { date: '', strip: '', ambiguous: amb }
    const num = numericDate(dl[1])
    if (num && !dl[1].replace(/\b\d{1,2}[/.]\d{1,2}[/.]\d{4}\b/, '').trim()) return ok(num) ? { date: num, strip: t } : { date: '', strip: '' }
    const line = !dl[1].replace(ANY_DATE_RE, '').trim() ? parseAnyDate(dl[1]) : ''
    if (line) return ok(line) ? { date: line, strip: t } : { date: '', strip: '' }
  }
  // The first line of the notes ("Tessaly kickoff 2026-11-02", "# Call 17 Nov
  // 2026"), unless it is a routed entry: a deadline in an entry is not the
  // meeting date. Two different dates on it are unclear: undated.
  // An ingest provenance line ("via:slack Title (staged <time>; file x)")
  // counts by its title only: the staging time is today, not the meeting.
  const first = (clean.match(/^\s*([^\n]*)/) || [])[1].trim()
    .replace(/^via:\S*\s*/i, '').replace(/\s*\(staged [^)]*\)\s*$/i, '')
  if (!first || ROUTED.test(first)) return { date: '', strip: '' }
  const found = [...new Set((first.match(ANY_DATE_RE) || []).map(parseAnyDate).filter(Boolean))]
  if (found.length === 1 && ok(found[0])) return { date: found[0], strip: '' }
  const numeric = !found.length && numericDate(first)
  if (numeric) return ok(numeric) ? { date: numeric, strip: '' } : { date: '', strip: '' }
  const amb = !found.length && ambiguousDate(first)
  return amb ? { date: '', strip: '', ambiguous: amb } : { date: '', strip: '' }
}
// A numeric date such as 02/11/2026 reads as 2 Nov or 11 Feb: never guessed.
// One with a part above 12 (19.11.2026, 11/19/2026) has one reading only.
function numericDate(text) {
  const m = String(text || '').match(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/)
  if (!m) return ''
  const a = Number(m[1]), b = Number(m[2])
  const iso = (d, mo) => { const s = `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return isIsoDate(s) ? s : '' }
  if (a > 12 && b <= 12) return iso(a, b)
  if (b > 12 && a <= 12) return iso(b, a)
  return ''
}
function ambiguousDate(text) {
  if (numericDate(text)) return ''
  const m = String(text || '').match(/\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/)
  return m ? m[0] : ''
}
// A date on the entry's own line: "decision: [2026-11-20] ..." or
// "decision: 2026-11-20 - ...". A date later in the text (a deadline, a cited
// document) is not the entry date.
function entryLineDate(body) {
  const m = String(body || '').match(new RegExp(`^\\s*\\[?(${ANY_DATE_RE.source})\\]?\\s*(?:[:\\-\\u2013\\u2014,]\\s*)?`, 'i'))
  const d = m ? parseAnyDate(m[1]) : ''
  return d && d <= new Date().toISOString().slice(0, 10) ? { date: d, rest: String(body).slice(m[0].length) } : null
}

function routeDebriefInput(eng, input, { dry, force, sealed = [], allowReplay = false, meetingDate = '' }) {
  input = masking.restore(input)
  masking.mask(splitPrivate(input, { sealDangling: true }).clean)
  if (!dry && !debriefTransactionActive) {
    ensureMemoryGit(eng)
    return withDebriefRecords(eng, () => {
      const result = routeDebriefInput(eng, input, { dry, force, sealed, allowReplay, meetingDate })
      // Consuming the review is part of the write. If cleanup fails, restoring
      // both the records and proposal makes the next explicit apply safe.
      for (const file of [DEBRIEF_PROPOSE, DEBRIEF_PRIVATE, DEBRIEF_SEAL]) {
        try { fs.unlinkSync(path.join(eng, file)) } catch (error) {
          if (error.code !== 'ENOENT') throw new Error(formatFsError(error, 'remove', file))
        }
      }
      return result
    }, undefined, { undoable: true })
  }
  const repeats = repeatedDebriefStatements(eng, input, { dated: Boolean(meetingDate || meetingDateFromNotes(input).date) })
  // A retired-risk match is skipped below, so it alone never forces --allow-replay.
  if (repeats.length > repeats.retired.length && !dry && !allowReplay) throw new Error('source-backed statement already recorded; review the existing record and newer next action. Explicitly confirm a repeat with --allow-replay, or remove the repeated statement from your input or pending proposal.')
  const d = new Date()
  const today = d.toISOString().slice(0, 10)
  // Dated entries take the meeting date: --date first, then the date the notes
  // state about themselves; otherwise the apply date. Never a guessed date.
  const stated = meetingDateFromNotes(input)
  if (stated.strip) input = input.replace(/\r\n/g, '\n').replace(stated.strip, '')
  // The notes date: --date first, then the date the notes state about
  // themselves. Never today: with no date the entries are undated.
  const notesDate = meetingDate || stated.date || ''
  if (!meetingDate && stated.ambiguous) console.log(`ambiguous date ${masking.mask(stated.ambiguous)}; pass --date YYYY-MM-DD`)
  if (meetingDate && stated.date && meetingDate !== stated.date) {
    // The notes date can sit in a <private> block or private front matter: never print it.
    console.error(`warning: the notes date differs from --date ${meetingDate}; entries are dated ${meetingDate}`)
  }
  if (dry && notesDate) console.log(`entries dated ${notesDate} (meeting date${meetingDate ? ' from --date' : ' from the notes'})`)
  const counts = { decision: 0, risk: 0, delivery: 0, contact: 0, next: 0, signer: 0 }
  // One "undated" note per kind, not one per entry: the arrow line shows it.
  const undatedNoted = new Set()
  const noteUndated = kind => { if (!undatedNoted.has(kind)) { undatedNoted.add(kind); console.log(undatedKindNote(kind)) } }
  let nextActionDate = ''
  // A dated heading in the notes dates the lines under it, until the next heading.
  let sectionDate = ''
  const ctxLines = []
  let repeatedCtx = 0
  const knownStatements = new Map()
  const nextSections = [...String(readClean(eng, 'context.md') || '').matchAll(/^##\s+Next action\b[^\n]*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/gm)]
    .map(m => m[1].split('\n').map(l => l.trim().replace(/^[-*+]\s+/, '')).find(Boolean) || '').filter(Boolean)
  const currentNext = normalizeStatement(nextSections[nextSections.length - 1] || '')
  const knownContext = new Set(stripAllSections(String(readClean(eng, 'context.md') || ''), 'Next action').split('\n')
    .filter(l => /^\s*[-*+]\s+/.test(l)).map(l => l.replace(/^\s*[-*+]\s+/, '').replace(/\s+/g, ' ').trim()))
  let nextAction = ''
  if (!dry) ensureMemoryGit(eng)
  // Sealed blocks are pulled out before routing, so a <private> block's interior
  // lines are never previewed and never routed into decisions/risks/stakeholders
  // unsealed. They land verbatim in context.md instead: the preview a human
  // approves is exactly what --apply writes.
  const { clean: routable, blocks: inlinePrivate } = splitPrivate(input, { sealDangling: true })
  let privateBlocks = [...inlinePrivate, ...sealed]
  let skippedMarkers = 0
  // A sealed block already in context.md is not sealed again. Compare digests
  // of the block text, so the content is never printed or routed.
  if (!allowReplay && privateBlocks.length) {
    // Exact bytes: a note that changes only in spacing is still a new note.
    const digest = block => crypto.createHash('sha256').update(String(block)).digest('hex')
    const stored = new Set(splitPrivate(readEng(eng, 'context.md')).blocks.map(digest))
    const fresh = privateBlocks.filter(b => !stored.has(digest(b)))
    repeatedCtx += privateBlocks.length - fresh.length
    skippedMarkers = privateBlocks.length - fresh.length
    privateBlocks = fresh
  }
  for (const raw of routable.split('\n')) {
    let line = raw.trim()
    if (!line) continue
    if (/^#{1,6}\s/.test(line)) {
      const h = [...new Set((line.match(ANY_DATE_RE) || []).map(parseAnyDate).filter(Boolean))]
      sectionDate = h.length === 1 && h[0] <= today ? h[0] : ''
    }
    const bare = line.replace(/^[-*+]\s+/, '').replace(/^\*\*(decision|risk|delivery|contact|next|signer):?\*\*:?\s*/i, '$1: ')
    const m = bare.match(/^(decision|risk|delivery|contact|next|signer):\s*(.+)$/i)
    if (m) {
      const type = m[1].toLowerCase()
      let body = m[2]
      // The entry date: a leading date on its own line, the dated heading
      // above it, or the notes date. '' means undated.
      const own = type !== 'delivery' ? entryLineDate(body) : null
      if (own) body = own.rest
      const date = (own && own.date) || sectionDate || notesDate
      const hit = findSecretHit(body)
      if (hit && !force) {
        console.error(`skipped ${type} line - looks like a ${hit}. Redact it, or re-run with --force.`)
        continue
      }
      if (type === 'signer') {
        const who = proposedSigner(body)
        if (!who) { ctxLines.push(line); continue }
        // The same signer already named and logged: a replay, not news.
        if (!allowReplay) {
          const current = ((readClean(eng, 'success.md').match(/^\*\*Stakeholder who signs off:\*\*[^\S\n]*(.*)$/m) || [])[1] || '')
          if (!knownStatements.has('stakeholders.md')) knownStatements.set('stakeholders.md', recordStatementSet(eng, 'stakeholders.md'))
          if ((current.includes(who) || signerNameKey(current) === signerNameKey(who)) && knownStatements.get('stakeholders.md').has(normalizeStatement(`${who} signs off`))) { repeatedCtx++; continue }
        }
        // A different name next to a recorded signer is kept as "also named";
        // say so, with the signer who stays primary, so no change is silent.
        const stored = ((readClean(eng, 'success.md').match(/^\*\*Stakeholder who signs off:\*\*[^\S\n]*(.*)$/m) || [])[1] || '').trim()
        const bare = s => String(s || '').replace(/\s*\[source:[^\]]*\]/gi, '').trim()
        // Compare names without a role suffix: "Odile Frank, Director" is Odile Frank.
        const primary = proposedSigner(stored)
        const other = primary && signerNameKey(primary) !== signerNameKey(who) ? bare(primary) : ''
        if (dry) {
          // Show what apply writes: a name already on record (primary or also
          // named) keeps its stored wording; apply leaves success.md as it is.
          const alsoNamed = [...readClean(eng, 'success.md').matchAll(/^- also named:\s*(.+)$/gm)].map(a => a[1])
          const onRecord = [stored, ...alsoNamed].find(n => n && signerNameKey(n) === signerNameKey(who))
          console.log(onRecord
            ? `→ success.md  signer stays: ${previewLine(bare(onRecord))} (already on record; success.md unchanged)`
            : other
            ? `→ success.md  - also named: ${previewLine(who)} (signer on record stays ${previewLine(other)})`
            : `→ success.md  **Stakeholder who signs off:** ${previewLine(who)}`)
          if (!date) noteUndated('contact')
          console.log(`→ stakeholders.md  ${previewLine(`- [${date || 'undated'}] ${who} signs off`)}`)
        } else {
          if (setSigner(eng, who) && other) console.log(`signer: ${masking.mask(other)} stays the signer on record; ${masking.mask(bare(who))} added as also named - edit success.md if ${masking.mask(bare(who))} now replaces ${masking.mask(other)}`)
          if (!date) noteUndated('contact')
          appendLogEntry(eng, 'contact', datedEntry(eng, date, `${who} signs off`), { skipCommit: true })
        }
        counts.signer++
        continue
      }
      if (type === 'next') {
        // The current next action again changes nothing: no rewrite, so its
        // saved date stays.
        if (normalizeStatement(body) === currentNext) { repeatedCtx++; continue }
        // An earlier next action from the record history is a replay: setting it
        // would move the current next action back. Notes dated after the notes
        // that set the current one are news, even in the same words: a task that
        // waited behind another one is the next action again.
        const nextDate = currentNextDate(eng)
        if (!allowReplay && normalizeStatement(body) !== currentNext && !(date && nextDate && date > nextDate)) {
          if (!knownStatements.has('context.md#next')) knownStatements.set('context.md#next', earlierNextActions(eng))
          if (knownStatements.get('context.md#next').has(normalizeStatement(body))) {
            repeatedCtx++
            if (dry) console.log(`→ context.md ## Next action  skip: ${previewLine(body)} is an earlier next action; the current one stays`)
            continue
          }
        }
        // Same date rule as the ledger: notes dated before the notes that set
        // the current next action, or with no date of their own, keep theirs
        // as history in context.md.
        if (nextDate && normalizeStatement(body) !== currentNext && (undatedInputPolicy('next', { date, currentDate: nextDate }) === 'history' || date < nextDate)) {
          console.log(date
            ? `next action dated ${date} is older than the current next action (${nextDate}); kept as history`
            : `undated next action kept as history; pass --date to record it as current (current next action ${nextDate})`)
          const hist = `Earlier next action (${date || 'undated'}): ${body}`
          if (!allowReplay && knownContext.has(hist.replace(/\s+/g, ' ').trim())) { repeatedCtx++; continue }
          if (dry) console.log(`\u2192 context.md  - ${previewLine(hist)}`)
          else ctxLines.push(hist)
          continue
        }
        if (dry) console.log(`→ context.md ## Next action  - ${previewLine(body)}`)
        else {
          // Only one line is the next action; an earlier one in the same notes stays as a note.
          if (nextAction) {
            const also = `Also raised as next: ${nextAction}`
            if (!allowReplay && knownContext.has(also.replace(/\s+/g, ' ').trim())) repeatedCtx++
            else ctxLines.push(also)
          }
          nextAction = body
          nextActionDate = date
        }
        // Replaying the current next action changes nothing, so it is not counted as routed.
        if (!allowReplay && normalizeStatement(body) === currentNext) { repeatedCtx++; continue }
        counts.next++
        continue
      }
      if (type === 'delivery' && body.includes('|')) {
        const cells = deliveryCells(body)
        // A ledger row already on record (same date, slice, bucket and text) is
        // a replay. A new date is a new measurement, even when it returns to an
        // earlier result.
        if (!allowReplay) {
          if (!knownStatements.has('delivery.md#ledger')) knownStatements.set('delivery.md#ledger', recordedLedgerKeys(eng))
          if (!knownStatements.has('delivery.md#undated')) knownStatements.set('delivery.md#undated', undatedHistoryKeys(eng))
          const exact = ledgerRowKey([date || 'undated', ...cells])
          // A dated copy of a row kept as history by the undated rule is the
          // update itself, not a replay.
          if (knownStatements.get('delivery.md#ledger').has(exact) && !(date && knownStatements.get('delivery.md#undated').has(exact))) {
            repeatedCtx++
            if (dry) console.log(`\u2192 delivery.md ## Value ledger  skip: ${previewLine(body)} is already in the ledger`)
            continue
          }
        }
        // An incoming row dated before the current row for its slice and
        // bucket does not change the current state: say so, keep it as history.
        const ownDate = Boolean(date)
        const rowIssue = ledgerRowIssue(cells, { measuredDate: date })
        if (rowIssue) {
          console.log(`skipped delivery row "${previewLine(cells[0], 40)}" - ${rowIssue}`)
          continue
        }
        const plan = deliveryRowPlan(eng, cells, { ownDate, date })
        const { same, current, currentDate, isoOf } = plan
        // Notes that repeat an earlier row of this slice, while a different and
        // newer row is current, are a replay: the row has no date of its own
        // (only the meeting date, or today), so it must not become current.
        const text = r => ledgerRowKey([r.slice, r.bucket, r.promised, r.measured, r.accepted, r.evidence, r.rollback])
        const incoming = ledgerRowKey(cells)
        const undated = ownDate ? undatedHistoryKeys(eng) : new Set()
        const fullKey = r => ledgerRowKey([r.date, r.slice, r.bucket, r.promised, r.measured, r.accepted, r.evidence, r.rollback])
        const repeated = current && text(current) !== incoming ? [...same].reverse().find(r => r !== current && text(r) === incoming && !undated.has(fullKey(r))) : null
        let rowDate = date || 'undated'
        let insertBefore = ''
        if (plan.history && !repeated) {
          // Undated notes: history, dated as the current row, placed before it.
          if (!allowReplay && knownStatements.get('delivery.md#ledger').has(plan.historyKey)) {
            repeatedCtx++
            if (dry) console.log(`\u2192 delivery.md ## Value ledger  skip: ${previewLine(body)} is already in the ledger`)
            continue
          }
          rowDate = currentDate
          insertBefore = plan.before
          console.log(`${UNDATED_HISTORY_NOTE} (delivery row "${previewLine(cells[0], 40)}"; current row ${currentDate})`)
        } else if (repeated && (!ownDate || !currentDate || date <= currentDate)) {
          const was = isoOf(repeated) || 'undated'
          if (!allowReplay) {
            repeatedCtx++
            console.log(`REPLAY WARNING: delivery row "${previewLine(cells[0], 40)}" repeats an earlier ledger row (${was}) while a newer row (${currentDate || 'later in the ledger'}) is current - skipped; --allow-replay keeps it as history, dated ${was}`)
            continue
          }
          // Kept as history, on the date of the row it repeats, never today.
          rowDate = isoOf(repeated) || date || 'undated'
          console.log(`REPLAY WARNING: delivery row "${previewLine(cells[0], 40)}" repeats an earlier ledger row (${was}); kept as history, dated ${rowDate} (--allow-replay)`)
        } else if (currentDate && date && date < currentDate) console.log(`warning: delivery row "${previewLine(cells[0], 40)}" dated ${date} is older than the current ledger row (${currentDate}); kept as history`)
        if (!date && !insertBefore && !repeated) noteUndated('delivery row')
        if (dry) console.log(`\u2192 delivery.md ## Value ledger  ${previewLine(body)}${rowDate === 'undated' ? '  (undated)' : ''}${plan.replacesAccepted ? `  (replaces accepted row (${plan.replacesAccepted}))` : ''}`)
        else {
          const res = appendValueLedgerRow(eng, cells, { skipCommit: true, date: rowDate, insertBefore, historyMark: Boolean(insertBefore), insertAfter: repeated && allowReplay ? ledgerRowKey([repeated.date, repeated.slice, repeated.bucket, repeated.promised, repeated.measured, repeated.accepted, repeated.evidence, repeated.rollback]) : '' })
          if (res.notPlaced) { console.log(`could not place undated row; pass --date (delivery row "${previewLine(cells[0], 40)}" skipped)`); continue }
        }
        counts.delivery++
        continue
      }
      if (!allowReplay && !/\[source:[^\]]+\]/i.test(body)) {
        if (!knownStatements.has(LOG_FILES[type])) knownStatements.set(LOG_FILES[type], recordStatementSet(eng, LOG_FILES[type]))
        // The record stores the signal token in front of the text. Compare the
        // text and the color together: a new color on the same words is news.
        const sig = ((body.match(/\[signal:(red|amber|green|left)\]/i) || [])[1] || '').toLowerCase()
        const plain = body.replace(/\[signal:(red|amber|green|left)\]/i, '').trim()
        if (!knownStatements.has(`${LOG_FILES[type]}#bare`)) knownStatements.set(`${LOG_FILES[type]}#bare`, recordSignalStatementSet(eng, LOG_FILES[type], { bare: true, dated: Boolean(date) }))
        if (sig ? signalReplayed(eng, LOG_FILES[type], date, sig, plain, { dated: Boolean(date) }) : knownStatements.get(`${LOG_FILES[type]}#bare`).has(`|${bareStatement(plain)}`)) { repeatedCtx++; continue }
      }
      // A risk already retired is recorded, sourced or not; a replay must not
      // reopen it. --allow-replay reopens it, and the preview says so.
      if (type === 'risk') {
        if (!knownStatements.has('risks.md#retired')) knownStatements.set('risks.md#retired', retiredRiskSet(eng))
        if (knownStatements.get('risks.md#retired').has(retiredRiskKey(body.replace(/\[signal:(red|amber|green|left)\]/i, '')))) {
          if (allowReplay) {
            if (dry) console.log(`→ risks.md  will reopen: ${previewLine(body)} (retired)`)
          } else {
            repeatedCtx++
            if (dry) console.log(`→ risks.md  skip: ${previewLine(body)} is already retired`)
            continue
          }
        }
      }
      // An older-dated signal for a person who already has a newer one is
      // history: it keeps its own date, and the readers take the latest dated
      // signal, so the newer color stays current. Say so; it is not a replay.
      if (type === 'contact' && /\[signal:(red|amber|green|left)\]/i.test(body)) {
        if (!knownStatements.has('signal#history')) knownStatements.set('signal#history', parseSignalHistoryEntries(eng))
        const history = knownStatements.get('signal#history')
        const who = signalPersonName(body.replace(/\[signal:(red|amber|green|left)\]/i, '').replace(/\[source:[^\]]*\]/gi, ''))
        // The hint names the current entry and its source, so the cause shows.
        const newerEntry = who && date ? history.filter(h => h.date > date && sameSignalPerson(who, signalPersonName(h.text), history)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0).pop() : null
        const newer = newerEntry ? newerEntry.date : ''
        if (newer) console.log(`\u2192 stakeholders.md  older than the current signal; kept as history (signal dated ${date}; current signal ${newer} ${newerEntry.signal}: ${signalEntryShown(newerEntry)})`)
        // Undated notes cannot say they are newer: over a dated current signal
        // the entry is history, dated as the current signal and written before it.
        const mine = who ? history.filter(h => h.date && sameSignalPerson(who, signalPersonName(h.text), history)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0) : []
        const current = undatedInputPolicy('signal', { date, currentDate: mine.length ? mine[mine.length - 1].date : '' }) === 'history' ? mine[mine.length - 1] : null
        if (current) {
          const sig = body.match(/\[signal:(red|amber|green|left)\]/i)[1].toLowerCase()
          const plain = body.replace(/\[signal:(red|amber|green|left)\]/i, '').trim()
          if (!allowReplay && signalReplayed(eng, LOG_FILES[type], current.date, sig, plain)) { repeatedCtx++; continue }
          console.log(`${UNDATED_SIGNAL_NOTE} (current signal ${current.date})`)
          if (dry) console.log(`\u2192 stakeholders.md  ${previewLine(`- [${current.date}] [signal:${sig}] ${plain}`)}`)
          else insertSignalHistory(eng, datedEntry(eng, current.date, plain, sig), current.date, current.text)
          counts[type]++
          continue
        }
      }
      const sigInline = (body.match(/\[signal:(red|amber|green|left)\]/i) || [])[1]
      if (sigInline) body = body.replace(/\[signal:(red|amber|green|left)\]/i, '').trim()
      // No date: written as "[undated]", never with today's date. This
      // includes the first signal of a new person.
      const entryDate = date
      if (!date) noteUndated(type === 'contact' && sigInline ? 'signal' : type)
      const entry = dry ? `- [${entryDate || 'undated'}]${type === 'contact' && sigInline ? ` [signal:${sigInline.toLowerCase()}]` : ''} ${body}` : datedEntry(eng, entryDate, body, type === 'contact' && sigInline ? sigInline.toLowerCase() : '')
      if (dry) console.log(`→ ${LOG_FILES[type]}  ${previewLine(entry)}`)
      else appendLogEntry(eng, type, entry, { skipCommit: true })
      // A dated withdrawal of acceptance of a slice: the ledger readers count
      // it as a withdrawal row; propose the row itself too.
      if (type === 'decision' && date && eng) {
        const ledger = parseValueLedger(eng, { decisions: false }).rows
        const w = decisionWithdrawals(eng, ledger, [`- [${date}] ${body}`])[0]
        if (w) {
          const base = [...ledger].reverse().find(r => String(r.slice || '').replace(/\s+/g, ' ').trim().toLowerCase() === w.slice)
          // The suggested command holds placeholders only: no text from the
          // notes or the record goes into it, so it can never carry shell syntax.
          console.log(`\u2192 delivery.md ## Value ledger  propose: "${previewLine(base.slice, 40)}" withdrawn (decision ${date}) - close and status read it as a withdrawal; record the row: fde log delivery "<slice>|<bucket>|<promised>|<measured>|withdrawn|[source: <who, date>]|<rollback>" --date ${date}`)
        }
      }
      counts[type]++
    } else {
      if (findSecretHit(line) && !force) {
        console.error('skipped context line - looks like a secret. Redact it, or re-run with --force.')
        continue
      }
      // The marker line of a sealed block that is already recorded goes with it.
      if (skippedMarkers && line.replace(/^[-*+]\s+/, '') === PRIVATE_MARKER) {
        skippedMarkers--
        if (dry) console.log(`→ context.md  skip: ${PRIVATE_MARKER} block already sealed in the record`)
        continue
      }
      if (!allowReplay && !line.includes(PRIVATE_MARKER) && knownContext.has(line.replace(/\s+/g, ' ').trim())) { repeatedCtx++; continue }
      ctxLines.push(line)
    }
  }
  if (repeatedCtx) console.log(`skipped ${repeatedCtx} line${repeatedCtx === 1 ? '' : 's'} already in the record (--allow-replay adds ${repeatedCtx === 1 ? 'it' : 'them'} again)`)
  if (nextAction && !dry) setNextAction(eng, nextAction, nextActionDate)
  if (ctxLines.length || privateBlocks.length) {
    const clock = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    const stamp = `${notesDate || 'undated'} (applied ${today} ${clock})`
    if (dry) ctxLines.forEach(l => console.log(`→ context.md  - ${previewLine(l)}`))
    else {
      const bullets = ctxLines.length ? `${ctxLines.map(l => `- ${l}`).join('\n')}\n` : ''
      const sealed = privateBlocks.length ? sealedText(privateBlocks) : ''
      lockedAppendFile(path.join(eng, 'context.md'), `\n## Debrief - ${stamp}\n${bullets}${sealed}`)
    }
  }
  return { counts, ctxLines, date: notesDate, nextAction, privateBlocks }
}

function cmdDebrief(args) {
  const eng = resolveEngagement({ forWrite: true })
  if (!eng) { console.error(`no engagement - run: ${FDE} resume --init <name>`); process.exitCode = 2; return }
  const target = path.join(eng, DEBRIEF_PROPOSE)
  try {
    withFileLock(target, () => {
      ownedDebriefLocks.add(target)
      try { return runDebrief(args, eng) } finally { ownedDebriefLocks.delete(target) }
    }, { soft: true })
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}

function runDebrief(args, eng) {
  args = args.slice()
  const replayIdx = args.indexOf('--allow-replay')
  const allowReplay = replayIdx !== -1
  if (allowReplay) args.splice(replayIdx, 1)
  if (args.includes('--review')) {
    if (args.length !== 1 || allowReplay) throw new Error('use debrief --review alone to inspect the pending proposal')
    const proposal = path.join(eng, DEBRIEF_PROPOSE)
    const refused = refuseSymlinkWrite(proposal, { soft: true })
    if (refused) throw new Error(refused)
    if (!fs.existsSync(proposal)) throw new Error('nothing to review - run debrief --smart <notes> first')
    const stored = fs.readFileSync(proposal, 'utf8')
    if (splitPrivate(stored, { sealDangling: true }).blocks.length) throw new Error('pending proposal contains raw private content: do not open it with an agent. Recreate it through debrief --smart from local notes, using --replace-proposal only after confirmation.')
    const { clean: input } = splitPrivate(masking.restore(stored), { sealDangling: true })
    const safe = masking.mask(input)
    if (safe !== stored) atomicWriteFile(proposal, safe, { mode: 0o600, soft: true })
    return boundedDebriefPreview(eng, () => {
      printDebriefReview(input, eng)
      routeDebriefInput(eng, input, { dry: true, force: false })
    })
  }
  const dryIdx = args.indexOf('--dry-run')
  const dry = dryIdx !== -1
  if (dry) args.splice(dryIdx, 1)
  const smartIdx = args.indexOf('--smart')
  const smart = smartIdx !== -1
  if (smart) args.splice(smartIdx, 1)
  const applyIdx = args.indexOf('--apply')
  const apply = applyIdx !== -1
  if (apply) args.splice(applyIdx, 1)
  if (smart && apply) throw new Error('run --smart first, review the proposal, then confirm with --apply in a separate command')
  let force = false
  const forceIdx = args.indexOf('--force')
  if (forceIdx !== -1) { force = true; args.splice(forceIdx, 1) }
  // --date YYYY-MM-DD: the meeting date, for notes that do not state one.
  let meetingDate = ''
  const dateIdx = args.indexOf('--date')
  if (dateIdx !== -1) {
    meetingDate = args[dateIdx + 1] || ''
    if (!isIsoDate(meetingDate) || meetingDate > new Date().toISOString().slice(0, 10)) {
      throw new Error('usage: fde debrief ... --date YYYY-MM-DD (the meeting date: a real date, not in the future)')
    }
    args.splice(dateIdx, 2)
  }

  const replaceIdx = args.indexOf('--replace-proposal')
  const replace = replaceIdx !== -1
  if (replace) args.splice(replaceIdx, 1)
  if (replace && !smart) throw new Error('--replace-proposal requires --smart <notes>')

  if (!smart && !apply && !dry && fs.existsSync(path.join(eng, DEBRIEF_PROPOSE))) {
    throw new Error('pending proposal already exists. Review and apply it before writing another debrief.')
  }
  if (apply && !smart && args[0] && fs.existsSync(path.join(eng, DEBRIEF_PROPOSE))) {
    throw new Error('pending proposal already exists. Use debrief --apply without a notes file to apply that review.')
  }
  let input = ''
  let sealed = []
  if (apply && !smart && !args[0]) {
    try { input = stripControlChars(fs.readFileSync(path.join(eng, DEBRIEF_PROPOSE), 'utf8')) } catch (_) {
      console.error(`nothing to apply - run: ${FDE} debrief --smart <notes.md>   then   ${FDE} debrief --apply`)
      return void (process.exitCode = 1)
    }
    input = masking.restore(input)
    sealed = readSealedProposal(eng)
    const expected = readSealCount(eng)
    if (expected === null ? (!sealed.length && input.includes(PRIVATE_MARKER)) : sealed.length < expected) {
      console.error(`refused: the proposal seals a private note but ${DEBRIEF_PRIVATE} is missing or unreadable - applying now would drop it silently.`)
      console.error('re-run the propose step (fde debrief --smart <notes> | fde ingest propose <id>).')
      return void (process.exitCode = 1)
    }
  } else {
    input = readDebriefInput(args)
  }

    if (smart) {
    // The proposal carries --date as its first line, so --apply (a separate
    // command that reads only the proposal) dates entries the same way.
    // Read the notes' own date before classification: a dated heading can be
    // rewritten into a routed line ("risk: # ... review 2026-12-10") and lose it.
    const stated = meetingDateFromNotes(input)
    // A date from private notes stays out of the proposal file: apply with --date.
    const proposeDate = meetingDate || stated.date
    if (stated.private && !meetingDate) console.log('note: the meeting date is in private notes, so it does not date the entries; apply with --date <the meeting date> to date them')
    const smartText = smartProposeText(stated.strip ? input.replace(/\r\n/g, '\n').replace(stated.strip, '') : input)
    // --allow-replay keeps a retired-risk line: the person chose to reopen it.
    const { text: proposed, dropped, repeats } = allowReplay ? { text: smartText, dropped: [], repeats: [] } : dropRetiredRiskLines(eng, smartText, { dated: Boolean(proposeDate) })
    const { proposePath, clean, blocks } = writeProposal(eng, proposeDate ? `date: ${proposeDate}\n${proposed}` : proposed, { replace })
    boundedDebriefPreview(eng, () => {
    console.log('SMART PROPOSE (heuristic - review before apply; no new facts invented beyond line rewrites)\n')
    printDroppedRetired(dropped, repeats)
    printDebriefReview(clean, eng, { meetingDate, allowReplay })
    console.log('Prefix vocabulary (lines that route): decision:  risk:  delivery:  contact:  next:  signer:')
    console.log('Optional on a decision: [approved: Name YYYY-MM-DD]. Missing means unconfirmed.')
    console.log('Everything else → context.md. Keep the prefixes; the preview gate stays.\n')
    // The preview reads the replay choice the same way apply does.
    routeDebriefInput(eng, clean, { dry: true, force, sealed: blocks, allowReplay, meetingDate })
    }, { maxBytes: 8000 })
    if (!apply) {
      console.log(`\nproposal saved → ${proposePath}`)
      console.log(`confirm:  ${FDE} debrief --apply${allowReplay ? ' --allow-replay' : ''}`)
      console.log('(edit the propose file if mis-routed; debrief --review shows the pending REVIEW)')
      return
    }
    input = clean
    sealed = blocks
  }

  const route = () => routeDebriefInput(eng, input, { dry, force, sealed, allowReplay, meetingDate })
  const { counts, ctxLines, privateBlocks } = boundedDebriefPreview(eng, route, { proposal: false, maxBytes: smart ? 4000 : 12000 })
  if (!dry) {
    const hash = commitMemory(eng, 'debrief', {
      files: ['decisions.md', 'risks.md', 'delivery.md', 'stakeholders.md', 'success.md', 'context.md', SIGNAL_LEDGER],
    })
    if (hash) console.log(`memory @${hash}`)
  }
  const plural = {
    decision: 'decisions', risk: 'risks', delivery: 'deliveries', contact: 'contacts', next: 'next actions', signer: 'signers',
  }
  const parts = Object.keys(counts).filter(t => counts[t])
    .map(t => `${counts[t]} ${counts[t] === 1 ? (t === 'next' ? 'next action' : t) : plural[t]}`)
  if (ctxLines.length) parts.push(`${ctxLines.length} context line${ctxLines.length === 1 ? '' : 's'}`)
  if (privateBlocks.length) parts.push(`${privateBlocks.length} sealed private note${privateBlocks.length === 1 ? '' : 's'}`)
  if (privateBlocks.length) console.log('Private notes are hidden from CLI views, not encrypted; plaintext remains in local files and, after saving, Git history.')
  const verb = dry ? 'debrief would route' : 'debrief routed'
  console.log(parts.length ? `${verb} → ${parts.join(', ')}` : 'debrief empty - nothing routed')
}

// Pull sink: stage raw artifacts outside the memory ledger, then reuse debrief
// propose/apply. Never writes .fde/ until the FDE confirms apply. Source SaaS
// (Granola/Gmail/…) is not here - only staging + the existing confirm gate.
function inboxDir(eng) {
  return path.join(path.dirname(eng), '.inbox')
}

function sanitizeIngestToken(s, fallback) {
  const t = String(s || '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
  return t || fallback
}

function parseIngestFrontMatter(raw) {
  const text = String(raw || '')
  if (!text.startsWith('---\n')) return { meta: {}, body: text }
  const end = text.indexOf('\n---\n', 4)
  if (end === -1) return { meta: {}, body: text }
  const rawHead = text.slice(4, end)
  const balance = privateMarkerImbalance(rawHead)
  if (balance.unclosed || balance.stray || rawHead.lastIndexOf('<!--') > rawHead.lastIndexOf('-->')) {
    throw new Error('ingest refused: privacy boundaries must not cross the metadata separator')
  }
  const head = stripPrivate(rawHead)
  const body = text.slice(end + 5)
  const meta = {}
  for (const line of head.split('\n')) {
    const m = /^([a-z_]+):\s*(.*)$/i.exec(line.trim())
    if (m) meta[m[1].toLowerCase()] = m[2].trim()
  }
  return { meta, body }
}

// Inbox IDs select local staged files, never arbitrary filesystem paths.
function checkedInbox(eng) {
  const box = inboxDir(eng)
  let st
  try { st = fs.lstatSync(box) } catch (error) { if (error.code === 'ENOENT') return null; throw error }
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('ingest refused: inbox must be a real directory')
  return box
}

function readInboxItem(eng, name) {
  const box = checkedInbox(eng)
  if (!box || !name || /[\\/]/.test(name) || name === '.' || name === '..') throw new Error('ingest refused: invalid inbox item')
  let fd
  try {
    fd = fs.openSync(path.join(box, name), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
    const st = fs.fstatSync(fd)
    if (!st.isFile() || st.nlink !== 1) throw new Error('ingest refused: staged item must be a regular file with one link')
    if (st.size > DEBRIEF_MAX_BYTES) throw new Error('ingest refused: staged item exceeds the notes size limit')
    // Bound the actual read too: a file can grow after fstat.
    const buf = Buffer.alloc(DEBRIEF_MAX_BYTES + 1)
    let size = 0, n
    while (size < buf.length && (n = fs.readSync(fd, buf, size, buf.length - size, null))) size += n
    if (size > DEBRIEF_MAX_BYTES) throw new Error('ingest refused: staged item exceeds the notes size limit')
    return stripControlChars(buf.subarray(0, size).toString('utf8'))
  } finally { if (fd !== undefined) fs.closeSync(fd) }
}

function resolveInboxItem(eng, id) {
  const want = String(id || '').trim()
  if (!want || /[\\/]/.test(want) || want === '.' || want === '..') throw new Error('ingest refused: use an inbox filename or ID, not a path')
  const box = checkedInbox(eng)
  if (!box) return null
  const files = fs.readdirSync(box).filter(f => f.endsWith('.md'))
  if (files.includes(want)) return want
  const withMd = want.endsWith('.md') ? want : `${want}.md`
  if (files.includes(withMd)) return withMd
  const hits = files.filter(f => f.includes(want))
  return hits.length === 1 ? hits[0] : null
}

function cmdIngest(args) {
  args = args.slice()
  const sub = (args.shift() || '').toLowerCase()
  if (!['stage', 'list', 'propose', 'apply'].includes(sub)) {
    console.error('usage: fde ingest stage [--source NAME] [--title TEXT] [--force] [file|-]\n' +
      '       fde ingest list\n' +
      '       fde ingest propose <id> [--allow-replay]\n' +
      '       fde ingest apply')
    process.exit(1)
  }

  if (sub === 'apply') {
    cmdDebrief(['--apply', ...args])
    return
  }

  const eng = resolveEngagement({ forWrite: true })
  if (!eng) { console.error(`no engagement - run: ${FDE} resume --init <name>`); process.exit(2) }

  if (sub === 'list') {
    const box = checkedInbox(eng)
    if (!box) {
      console.log(`inbox empty → ${inboxDir(eng)}`)
      console.log('(stage with: fde ingest stage --source granola notes.md)')
      return
    }
    const files = fs.readdirSync(box).filter(f => f.endsWith('.md')).sort().reverse()
    if (!files.length) {
      console.log(`inbox empty → ${box}`)
      return
    }
    console.log(`INBOX → ${box}\n`)
    for (const f of files) {
      const raw = readInboxItem(eng, f)
      const { meta } = parseIngestFrontMatter(raw)
      const src = meta.source || '?'
      const title = meta.title || ''
      const when = meta.staged || ''
      console.log(`  ${f}${title ? `  ${title}` : ''}  via:${src}${when ? `  ${when}` : ''}`)
    }
    console.log(`\npropose:  ${FDE} ingest propose <id>`)
    return
  }

  if (sub === 'propose') {
    const replayAt = args.indexOf('--allow-replay')
    const allowReplay = replayAt !== -1
    if (allowReplay) args.splice(replayAt, 1)
    const id = args[0]
    if (!id) { console.error('usage: fde ingest propose <id>'); process.exit(1) }
    const item = resolveInboxItem(eng, id)
    if (!item) {
      console.error(`ingest propose: no staged item matching "${id}" - run: ${FDE} ingest list`)
      process.exit(1)
    }
    const raw = readInboxItem(eng, item)
    const { meta, body } = parseIngestFrontMatter(raw)
    const source = meta.source || 'manual'
    const title = meta.title || path.basename(item, '.md')
    const stamped = meta.staged || 'unknown'
    const viaLine = `via:${source} ${title} (staged ${stamped}; file ${path.basename(item)})`
    const input = `${viaLine}\n\n${body.trim()}\n`
    if (Buffer.byteLength(input) > DEBRIEF_MAX_BYTES) {
      console.error(`ingest propose refused: staged item is over ${DEBRIEF_MAX_BYTES} bytes after provenance. Split it.`)
      process.exit(1)
    }
    let proposal
    const ingestSmart = smartProposeText(input)
    const { text: ingestText, dropped, repeats } = allowReplay ? { text: ingestSmart, dropped: [], repeats: [] } : dropRetiredRiskLines(eng, ingestSmart)
    try { proposal = writeProposal(eng, ingestText) } catch (error) { console.error(error.message); process.exitCode = 1; return }
    const { proposePath, clean, blocks } = proposal
    boundedDebriefPreview(eng, () => {
    console.log(`INGEST PROPOSE from ${path.basename(item)} (via:${source})\n`)
    printDroppedRetired(dropped, repeats)
    printDebriefReview(clean, eng, { allowReplay })
    routeDebriefInput(eng, clean, { dry: true, force: false, sealed: blocks, allowReplay })
    })
    console.log(`\nproposal saved → ${proposePath}`)
    console.log(`confirm:  ${FDE} ingest apply${allowReplay ? ' --allow-replay' : ''}`)
    console.log('(agent: rewrite lines with decision:/risk:/contact:/next: prefixes before apply)')
    return
  }

  // stage
  let source = 'manual'
  let title = ''
  let force = false
  const rest = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--source' && args[i + 1]) { source = args[++i]; continue }
    if (args[i] === '--title' && args[i + 1]) { title = args[++i]; continue }
    if (args[i] === '--force') { force = true; continue }
    rest.push(args[i])
  }
  // Redact before slugification: filenames no longer retain privacy markers.
  const cleanMetadata = value => masking.mask(splitPrivate(value, { sealDangling: true }).clean).replace(/[\r\n]+/g, ' ')
  source = sanitizeIngestToken(cleanMetadata(source), 'manual')
  title = cleanMetadata(title)
  const titleSlug = sanitizeIngestToken(title || 'notes', 'notes')
  if (!title) title = titleSlug

  let input = ''
  if (rest[0] && rest[0] !== '-') {
    const p = path.resolve(rest[0])
    try {
      const st = fs.statSync(p)
      if (st.size > DEBRIEF_MAX_BYTES) {
        console.error(`ingest stage refused: ${rest[0]} is ${st.size} bytes (max ${DEBRIEF_MAX_BYTES}). Split or stage a relevant section.`)
        process.exit(1)
      }
      input = stripControlChars(fs.readFileSync(p, 'utf8'))
    } catch (e) {
      failFs(e, 'read', p)
    }
  } else {
    input = stripControlChars(fs.readFileSync(0, 'utf8'))
    if (Buffer.byteLength(input) > DEBRIEF_MAX_BYTES) {
      console.error(`ingest stage refused: stdin is over ${DEBRIEF_MAX_BYTES} bytes. Split the notes.`)
      process.exit(1)
    }
  }
  if (!input.trim()) {
    console.error('ingest stage refused: empty input')
    process.exit(1)
  }
  const hit = findSecretHit(input)
  if (hit && !force) { refuseSecret('ingest stage', hit); process.exit(1) }
  if (hit && force) console.error(`warning: staging possible ${hit} (--force)`)

  const box = inboxDir(eng)
  try {
    if (!checkedInbox(eng)) {
      try { fs.mkdirSync(box) } catch (error) { if (error.code !== 'EEXIST') throw error }
    }
    checkedInbox(eng)
  } catch (e) { failFs(e, 'create inbox', box) }
  const compact = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
  const stem = `${compact}-${source}-${titleSlug}`
  let id, dest
  // Serialize name selection with the write: two agents can stage in one second.
  withFileLock(path.join(box, '.stage'), () => {
    let suffix = 0
    while (true) {
      id = `${stem}${suffix ? `-${suffix}` : ''}.md`
      dest = path.join(box, id)
      try { fs.lstatSync(dest); suffix++ }
      catch (error) { if (error.code === 'ENOENT') break; throw error }
    }
    const body = [
      '---',
      `source: ${source}`,
      `title: ${title.replace(/\n/g, ' ')}`,
      `staged: ${new Date().toISOString()}`,
      `id: ${id}`,
      '---',
      '',
      input.replace(/\s+$/, '') + '\n',
    ].join('\n')
    atomicWriteFile(dest, body)
  })
  console.log(`staged → ${dest}`)
  console.log(`id: ${id}`)
  console.log(`next:   ${FDE} ingest propose ${id}`)
  console.log('(does not write .fde/ - confirm via propose → apply)')
}

function cmdLint(args) {
  const { lintHeadlines, MAX_WORDS } = require('./lib/headline-lint')
  const file = args.find(a => !a.startsWith('-'))
  let doc, where
  if (file) {
    if (!fs.existsSync(file)) { console.error(`no such file: ${file}`); process.exit(2) }
    doc = stripPrivate(fs.readFileSync(file, 'utf8'))
    where = path.basename(file)
  } else {
    const eng = resolveEngagement()
    if (!eng) { console.error(`no engagement - bind a client first, or pass a draft file: ${FDE} lint <file>`); process.exit(2) }
    doc = readClean(eng, 'delivery.md')
    where = 'delivery.md'
    console.log(`FDE LINT - ${engagementSlugFromPath(eng)}`)
  }
  const { headlines, fails } = lintHeadlines(doc)
  if (!headlines.length) {
    console.log(`no headline found in the newest Status or Exec narrative block of ${where}. Add a **Headline:** or **Governing thought:** line under a "## Status - YYYY-MM-DD" or "## Exec narrative - YYYY-MM-DD" heading.`)
    return
  }
  for (const h of headlines) {
    console.log(`${h.issues.length ? 'FAIL' : 'PASS'}  ${where}:${h.line}  ${masking.mask(h.section)} · ${h.label}`)
    console.log(`      ${masking.mask(context.clipMaskedUtf8(h.text, 240))}`)
    for (const i of h.issues) console.log(`      - ${masking.mask(i)}`)
  }
  console.log(`${headlines.length} headline(s) · ${fails} issue(s) · max ${MAX_WORDS} words; the agent still judges whether each headline gives the meaning, not the numbers`)
  if (fails) process.exitCode = 1
}

function cmdReceipts(args) {
  const term = args.join(' ').trim()
  if (!term) { console.error('usage: fde receipts <search term>'); process.exit(2) }
  const eng = resolveEngagement()
  if (!eng) { console.error(`no engagement - bind a client first: ${FDE} resume --init <name>`); process.exit(2) }
  const recordFiles = ['decisions.md', 'delivery.md', 'success.md', 'risks.md', 'stakeholders.md']
  const workingFiles = ['brief.md', 'assumptions.md', 'reality.md', 'context.md']
  const dirty = new Set(memoryDirtyManual(eng))
  const records = [], claims = []
  for (const file of [...recordFiles, ...workingFiles]) {
    const document = context.blankPreservedCopies(readClean(eng, file))
    const scaffold = new Set((templatesDir() ? readClean(templatesDir(), file) : '').split('\n').map(line => line.trim()))
    const decisionSources = new Map()
    if (file === 'decisions.md') for (const entry of datedDecisions(document)) {
      for (let line = entry.line; line < entry.line + entry.text.split('\n').length; line++) decisionSources.set(line, entry)
    }
    const seenEntries = new Set()
    const rowSources = tableRowSources(document)
    document.split('\n').forEach((line, i) => {
      if (!line.toLowerCase().includes(term.toLowerCase())) return
      const entry = decisionSources.get(i + 1)
      if (entry && seenEntries.has(entry.line)) return
      if (entry) seenEntries.add(entry.line)
      const sourceText = entry ? entry.text : line
      // A record file name alone ("evals.md" in a plan row) points at the
      // record, it does not cite where a fact came from.
      const ref = sourceReference(sourceText)
      const inline = RECORD_FILE_RE.test(ref) ? '' : ref
      const source = inline || (entry ? '' : rowSources.get(i) || '')
      if (!source && scaffold.has(line.trim())) return
      const sources = inline ? sourceReferences(sourceText) : source ? [source] : []
      const attribution = masking.mask(sources.join('; '))
      const displayed = Buffer.byteLength(attribution) <= 320 ? attribution : context.clipMaskedUtf8(attribution, 240) + '… [sources truncated; use fde recall]'
      // The attribution is appended once below, so drop inline tags from the excerpt.
      const excerpt = masking.mask((entry ? entry.text : line.trim()).replace(source ? /\s*\[source:[^\]]*\]/gi : /$^/, ''))
      const excerptLimit = entry ? 1400 : 160
      const body = context.clipMaskedUtf8(excerpt, excerptLimit) + (Buffer.byteLength(excerpt) > excerptLimit ? ' [excerpt truncated; use fde recall]' : '')
      const hit = `  ${file}:${entry ? entry.line : i + 1}  ${body}${source ? ` [${sources.length > 1 ? 'sources' : 'source'}: ${displayed}]` : ' [source missing]'}${dirty.has(file) ? '  dirty file - review manual edits' : ''}`
      ;(recordFiles.includes(file) && source ? records : claims).push({ file, hit, undated: UNDATED_ENTRY_RE.test(line) })
    })
  }
  // Alternate the latest and earliest matching lines per file. Otherwise a
  // long history can spend the entire packet on approvals before a withdrawal.
  // An "[undated]" entry has no place in date order: it is listed after the
  // dated sample, never as the latest.
  const select = hits => {
    const groups = new Map()
    const undated = []
    for (const { file, hit, undated: u } of hits) {
      if (u) { undated.push(hit); continue }
      if (!groups.has(file)) groups.set(file, [])
      groups.get(file).push(hit)
    }
    const selected = []
    let latest = true
    while (selected.length < 24 && [...groups.values()].some(group => group.length)) {
      for (const group of groups.values()) {
        if (group.length && selected.length < 24) selected.push(latest ? group.pop() : group.shift())
      }
      latest = !latest
    }
    for (const hit of undated) if (selected.length < 24) selected.push(`${hit}  (undated: not ranked by date)`)
    return `Selected ${selected.length} of ${hits.length} matching lines; omitted matches require a narrower search.\n` + selected.join('\n')
  }
  const sections = ['RECEIPTS (dated evidence): a cited record is not proof of customer approval. File line numbers refer to the redacted view. Latest and earliest matching lines are sampled; file order is not authority. Check conflicting records.']
  if (records.length) sections.push('ON RECORD (source-backed; check stated dates and status):\n' + select(records))
  if (!records.length && claims.length) sections.push('No source-backed record matched. The notes below do not establish agreement; verify with the relevant decision owner when known.')
  if (claims.length) sections.push('CLAIMS & working notes (verify source and approval before citing):\n' + select(claims))
  if (!records.length && !claims.length) sections.push(`no record of "${term}" - a gap in the record, not proof of absence`)
  process.stdout.write(maskedSections(sections))
}

// Portable snapshot; stdout is read-only. --out creates a new file and never
// overwrites an engagement record, existing file, or symlink.
// Who decides what, and who is who: the first questions of the next person.
function handoffPeople(eng) {
  const md = readClean(eng, 'stakeholders.md')
  const rights = decisionRightsRows(md).map(r => `- ${r.decision}: ${r.decider || '(unknown)'}${r.status ? ` [${r.status}]` : ''}`)
  // The latest dated signal wins over the table cell, as in status and prep.
  const latest = new Map(graphStakeholders(eng).map(p => [p.name, p.signal]))
  const people = stakeholderRows(md).map(p => `- ${p.name}${p.role ? `: ${p.role}` : ''}${/^left$/i.test(latest.get(p.name) || p.stance) ? ' (left this work)' : ''}`)
  return `## People and decision rights - stakeholders.md\n${[...rights, ...people].join('\n') || '(none recorded; ask who approves a release and who accepts the result)'}`
}

// What a colleague needs to continue the work: the saved build checkpoint, open
// commitments and questions, and a plain list of what the record does not hold.
function handoffOpenWork(eng) {
  const ctx = readClean(eng, 'context.md')
  const checkpoint = stripTemplateNoise(context.implementationCheckpoint(ctx).checkpoint).trim()
  const items = pendingItems(ctx)
  const shown = items.slice(0, 20)
  // "## Access" lists the grants to revoke at close. What the next person needs
  // is a different list; a header row alone names nothing.
  const next = stripTemplateNoise(sectionBody(readClean(eng, 'handoff.md'), 'Next person')).trim()
  const rows = next.split('\n').filter(l => /^\s*\|/.test(l) && !isTableSep(l.trim()))
  const access = rows.length > 1 || /^\s*[-*]\s+\S/m.test(next)
  const missing = [
    !access && 'access: no list under "Next person" in handoff.md. Name each system, the grant, and who approves it for the next person.',
    !checkpoint && 'build state: no implementation checkpoint. Name the repository, branch and revision, the environment, what passes, what is half done and the next step.',
    !items.length && 'commitments: no open commitment or question. Confirm that nothing is owed.',
  ].filter(Boolean)
  // The missing list comes first: a small packet cuts the end of a section.
  return `## Open work - context.md\n${missing.length ? `### Missing for the next person\n${missing.map(m => '- ' + m).join('\n')}\n\n` : ''}### Build checkpoint (saved state; check the working tree before you act)\n${checkpoint || '(none recorded)'}\n\n### Commitments and questions (${items.length} open on record${items.length > shown.length ? `; first ${shown.length} listed` : ''})\n${shown.map(i => '- ' + i).join('\n') || '(none recorded)'}`
}

function cmdHandoff(args, label = 'Handoff') {
  let parsed
  try { parsed = contextBudget(args) } catch (e) { console.error(e.message); process.exit(1) }
  let out = ''
  if (parsed.args.length) {
    if (parsed.args.length !== 2 || parsed.args[0] !== '--out' || !parsed.args[1] || parsed.args[1].startsWith('--')) {
      console.error('usage: fde handoff [--out new-file.md] [--max-bytes 4096..65536]'); process.exit(1)
    }
    out = path.resolve(parsed.args[1])
  }
  const eng = resolveEngagement()
  if (!eng) {
    const skill = label === 'Handoff' ? 'handoff' : 'readout'
    console.error(`This command exports an existing customer record; none is selected.\nFor a standalone draft, ask your agent to use the ${skill} skill with supplied notes; no record is required.\nTo keep an ongoing customer record, run: ${FDE} resume --init <name>`)
    process.exit(2)
  }
  const success = stripTemplateNoise(readClean(eng, 'success.md'))
  const signer = ((success.match(/^\*\*Stakeholder who signs off:\*\*[^\S\n]*(.*)$/m) || [])[1] || '').trim()
  // A superseded row is history, not a live claim: list it apart, marked.
  const ledgerAll = markSupersededRows(parseValueLedger(eng).rows)
  const ledger = ledgerAll.filter(r => !r.superseded)
  const superseded = ledgerAll.filter(r => r.superseded)
  const rowText = r => r.withdrawnByDecision
    ? `- ${r.slice || 'Unnamed slice'}: promised ${r.promised || '(missing)'}; measured ${r.measured || '(missing)'}; withdrawn (decision ${r.withdrawnByDecision})`
    : `- ${r.slice || 'Unnamed slice'}: promised ${r.promised || '(missing)'}; measured ${r.measured || '(missing)'}; accepted by ${r.accepted || '(missing)'}; evidence ${r.evidence || '(missing)'}`
  const decisions = datedDecisions(readClean(eng, 'decisions.md'))
  const undated = undatedDecisions(readClean(eng, 'decisions.md'))
  const selected = decisions.slice(-8)
  const records = selected.filter(d => hasSource(d.text))
  const claims = selected.filter(d => !hasSource(d.text))
  const decisionText = d => `${d.text} (decisions.md:${d.line}, redacted view)`
  const next = stripTemplateNoise(sectionBody(readClean(eng, 'context.md'), 'Next action', { lastNonEmpty: true }))
  const gaps = collectDoctorIssues(eng, { readiness: true })
  const drills = sectionBody(readClean(eng, 'runbook.md'), 'Drill log').split('\n').filter(l => /^\s*[-*]\s/.test(l)).slice(-4).join('\n')
  const report = maskedSections([
    `# ${label}: ${engagementSlugFromPath(eng)}\nSnapshot: ${new Date().toISOString()} · memory ${memoryHead(eng) || 'unversioned'}\nRead-only record, not proof of approval. Confirm sources with the named customer before relying on a claim. Private blocks are excluded; review remaining client information before sharing.`,
    `## Constraints - trust-profile.md\n${stripTemplateNoise(readClean(eng, 'trust-profile.md')) || '(missing)'}`,
    `## Signer and success - success.md\nSigner: ${signer || '(missing; do not infer)'}\n${success || '(missing)'}`,
    `## Next action - context.md\n${next || '(missing)'}\n\n## Open risks - risks.md\n${openRiskLines(eng).map(l => '- ' + l).join('\n') || '(none recorded; not proof of no risk)'}`,
    label === 'Handoff' ? handoffOpenWork(eng) : '',
    label === 'Handoff' ? handoffPeople(eng) : '',
    label === 'Handoff' ? `## Operational handoff - handoff.md\n${stripTemplateNoise(readClean(eng, 'handoff.md')) || '(missing; record recovery steps and the operating owner before rotation)'}${drills ? `\n\n### Latest drills - runbook.md\n${drills}` : ''}` : '',
    `## Accepted value - recorded assertion with source\nOnly structured value-ledger rows are summarized here; review other notes in delivery.md before presenting or handing over this record.\n${ledger.filter(r => r.state === 'accepted').map(rowText).join('\n') || '(none)'}\n\n## CLAIMS and unmeasured promises\n${ledger.filter(r => r.state !== 'accepted').map(r => rowText(r) + ' [' + r.state + ']' + (r.acceptanceIssue ? '; ' + r.acceptanceIssue : '')).join('\n') || '(none)'}${superseded.length ? `\n\n## Superseded value rows - replaced by a later row for the same slice\n${superseded.map(r => rowText(r) + ' [superseded]' + (r.acceptanceIssue ? '; ' + r.acceptanceIssue : '')).join('\n')}` : ''}`,
    `## ON RECORD decisions - source supplied, not automatic approval\n${records.map(decisionText).join('\n') || '(none)'}\n\n## CLAIM decisions - source missing\n${claims.map(decisionText).join('\n') || '(none)'}\nSelected ${selected.length} of ${decisions.length} dated decisions. Retrieve older or conflicting decisions with fde recall.${undated.length ? `\n\n## Undated decisions - no meeting date on record, not ranked with the dated ones\n${undated.slice(-8).map(d => decisionText(d) + (hasSource(d.text) ? '' : ' [source missing]')).join('\n')}\nSelected ${Math.min(undated.length, 8)} of ${undated.length} undated decisions.` : ''}`,
    `## Gaps before relying on this packet\n${gaps.map(g => '- ' + g).join('\n') || '(no deterministic lint gaps; human review still required)'}`,
  ], parsed.maxBytes)
  if (!out) { process.stdout.write(report); return }
  try {
    // Exclusive creation fails closed for files and links. Resolve the parent
    // first so a directory link cannot redirect an export into .fde/.
    const parent = fs.realpathSync(path.dirname(out))
    const target = path.join(parent, path.basename(out))
    const root = fs.realpathSync(eng)
    if (parent.split(path.sep).includes('.fde') || target === root || target.startsWith(root + path.sep)) throw new Error('export outside .fde/; engagement records are not export destinations')
    fs.writeFileSync(target, report, { flag: 'wx', mode: 0o600 })
    console.log(`${label.toLowerCase()} → ${out}`)
  } catch (e) {
    console.error(e.code === 'EEXIST' ? `${out} already exists; choose another path or remove it first` : `could not export packet: ${e.message}`)
    process.exit(1)
  }
}

function cmdRecall(args) {
  let maxBytes
  try { ({ args, maxBytes } = contextBudget(args)) } catch (e) { console.error(e.message); process.exit(2) }
  const query = args.join(' ').trim()
  if (!query || Buffer.byteLength(query) > 2048 || args.some(a => a.startsWith('--'))) {
    console.error('usage: fde recall <topic> [--max-bytes 4096..65536]'); process.exit(2)
  }
  const eng = resolveEngagement()
  if (!eng) { console.error(`no engagement - bind a client before recall: ${FDE} resume --init <name>`); process.exit(2) }
  const files = ['context.md', 'trust-profile.md', 'success.md', 'decisions.md', 'risks.md', 'delivery.md', 'stakeholders.md', 'brief.md', 'reality.md', 'assumptions.md', 'terrain.md', 'handoff.md', 'patterns.md']
  // Never follow a directory link into another customer's record.
  const retrospectiveDir = path.join(eng, 'retrospectives')
  let omitted = false
  try {
    if (fs.lstatSync(retrospectiveDir).isDirectory()) {
      const names = fs.readdirSync(retrospectiveDir).filter(name => {
        if (!/^\d{4}-\d{2}-\d{2}-.+\.md$/.test(name)) return false
        try { return fs.lstatSync(path.join(retrospectiveDir, name)).isFile() } catch (_) { return false }
      }).sort().reverse()
      omitted = names.length > 100
      files.push(...names.slice(0, 100).map(name => `retrospectives/${name}`))
    }
  } catch (_) {}
  const result = context.recallSections(files.map(file => ({ file, text: context.blankPreservedCopies(readClean(eng, file)) })), query, 12, masking.mask)
  process.stdout.write(maskedSections([
    `RECALL - ${eng}\n${result.total ? `${result.sections.length} of ${result.total} matching lines; refine the query if evidence is omitted.` : 'No matching record. This is not proof that the event never happened.'}\nSources are local record assertions; verify dates, supersession and approval scope.`,
    ...result.sections,
    omitted ? 'Older retrospectives omitted: searched at most the 100 newest dated files.' : '',
  ], maxBytes))
}

function cmdCapture() {
  const eng = resolveEngagement({ forWrite: true })
  if (!eng) process.exit(0) // silent: capture must never break a session
  // Workspace git facts (cwd), not the engagement memory repo.
  const branch = sh('git branch --show-current')
  const lastCommit = sh("git log -1 --format='%h %s'")
  // porcelain lines are "XY path" - sh() trims, so parse by first whitespace
  const changed = sh('git status --porcelain').split('\n').filter(Boolean).slice(0, 8)
    .map(l => l.trim().split(/\s+/).slice(1).join(' ')).join(' ')
  const updated = fs.readdirSync(eng).filter(f => {
    if (!f.endsWith('.md') || f === 'context.md') return false
    try { return (Date.now() - fs.statSync(path.join(eng, f)).mtimeMs) < 12 * 3600 * 1000 } catch (_) { return false }
  }).join(' ')
  if (!changed && !updated) process.exit(0) // idle session - keep memory clean
  const d = new Date()
  const localDate = [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
  const stamp = `${localDate} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  let block = `\n<!-- fdeops auto-capture -->\n## Session end - ${stamp}\n`
  if (branch) block += `- workspace: \`${branch}\` @ ${lastCommit || 'no commits yet'}\n`
  if (changed) block += `- uncommitted: ${changed}\n`
  if (updated) block += `- engagement files updated: ${updated}\n`
  try {
    ensureMemoryGit(eng)
    lockedAppendFile(path.join(eng, 'context.md'), block, { soft: true })
    commitMemory(eng, 'session capture', { files: ['context.md'] })
  } catch (_) {}
}

function cmdPreserve() {
  try {
    const eng = resolveEngagement({ forWrite: true })
    if (!eng || !fs.existsSync(path.join(eng, 'context.md'))) return
    const marker = '[fdeops context preserved'
    const today = new Date().toISOString().slice(0, 10)
    const decisionLines = readClean(eng, 'decisions.md').split('\n')
    if (decisionLines[decisionLines.length - 1] === '') decisionLines.pop()
    const recentDecisions = decisionLines.slice(-20).join('\n')
    const openRisks = readClean(eng, 'risks.md').split('\n')
      .filter(line => /open|active|unresolved/i.test(line))
      .slice(0, 8)
      .join('\n')
    const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
    const block = `\n---\n${marker} at ${timestamp}]\nRecent decisions (tail):\n${recentDecisions}\n\nOpen risks:\n${openRisks}\n---\n`

    ensureMemoryGit(eng)
    const contextPath = path.join(eng, 'context.md')
    const blocked = refuseSymlinkWrite(contextPath, { soft: true })
    if (blocked) throw Object.assign(new Error(blocked), { code: blocked.includes('symlink') ? 'ESYMLINK' : 'EIRREGULAR' })
    withFileLock(contextPath, () => {
      const context = readEng(eng, 'context.md')
      const preservedToday = context.split('\n')
        .some(line => line.includes(marker) && line.includes(today))
      if (!preservedToday) fs.appendFileSync(contextPath, block)
    }, { soft: true })
    commitMemory(eng, 'context preserve', { files: ['context.md'] })
  } catch (_) {}
}

function cmdTriage() {
  const eng = resolveEngagement()
  if (!eng) {
    console.error(`no engagement - run: ${FDE} resume --init <name>`)
    process.exit(2)
  }
  // Session-start hooks call this - hygiene is proactive here (silent when clean),
  // and the record digest travels with it so a fresh session knows who signs.
  printTriageBlock(eng)
  for (const line of recordDigest(eng)) console.log(line)
  const owner = readOwner(eng) || writeOwnerIfMissing(eng)
  const head = memoryHead(eng)
  if (owner || head) {
    console.log(`  record: ${owner ? owner.email : '?'}${head ? `  memory@${head}` : '  (unversioned)'}`)
  }
}

function cmdOwner(args) {
  const eng = resolveEngagement({ forWrite: args[0] === 'set' })
  if (!eng) { console.error(`no engagement - run: ${FDE} resume --init <name>`); process.exit(2) }
  if (args[0] === 'set') {
    const email = args[1]
    if (!email || !email.includes('@')) {
      console.error('usage: fde owner set <email> [name...]')
      process.exit(1)
    }
    const name = args.slice(2).join(' ') || email.split('@')[0]
    ensureMemoryGit(eng)
    withFileLock(path.join(eng, OWNER_FILE), () => {
      atomicWriteFile(path.join(eng, OWNER_FILE), `name: ${name}\nemail: ${email}\nsource: owner set\n`)
    })
    const hash = commitMemory(eng, 'owner set', { files: [OWNER_FILE] })
    console.log(`owner → ${name} <${email}>${hash ? ` @${hash}` : ''}`)
    return
  }
  const o = readOwner(eng) || writeOwnerIfMissing(eng)
  console.log(`owner: ${o.name} <${o.email}>`)
  const head = memoryHead(eng)
  if (head) console.log(`memory HEAD: ${head}`)
  else console.log('memory HEAD: (unversioned - git init on next write)')
}

const { riskFingerprint } = riskAge

function findDuplicateOpenRisks(eng) {
  // Scan raw open risks (not extractRisks - that dedupes exact text).
  const md = readClean(eng, 'risks.md')
  const body = md.split(/^#{1,6}\s+Retired\b/im)[0] || md
  const items = []
  const table = parseMdTable(body)
  if (table) {
    const riskIdx = colIndex(table.headers, /^risk$/i)
    if (riskIdx !== -1) {
      for (const cs of table.rows) {
        const t = (cs[riskIdx] || '').trim()
        if (t) items.push(t)
      }
    }
  }
  for (const raw of body.split('\n')) {
    const t = raw.trim()
    const m = t.match(/^-\s*\[(?:\d{4}-\d{2}-\d{2}|undated)\]\s*(?:\[@[^\]]+\]\s*)?(.*)$/)
    if (m && m[1].trim()) items.push(m[1].trim())
  }
  const byKey = new Map()
  for (const text of items) {
    const key = riskFingerprint(text)
    if (key.length < 12) continue
    if (!byKey.has(key)) byKey.set(key, [])
    byKey.get(key).push(text)
  }
  return [...byKey.values()].filter(g => g.length >= 2)
}

// The bound client repo moved and delivery.md did not. This is the one place
// the CLI can catch "we shipped code and told the record nothing" without AI:
// registry gives the workspace(s) bound to this engagement, git gives commits
// newer than the last dated delivery line. Local reads only.
// Only dates that stamp an entry count: a ledger row's Date cell, a dated
// bullet, a dated heading. "trial night 2026-06-02" inside a Measured cell is a
// promise, not a receipt - and a future promise must not hide today's commits.
function latestDeliveryEntry(md) {
  const today = new Date().toISOString().slice(0, 10)
  let latest = { date: '', line: '' }
  for (const raw of stripTemplateNoise(md).split('\n')) {
    const t = raw.trim()
    const m = t.match(/^[-*]\s*\[(\d{4}-\d{2}-\d{2})\]/) ||
      t.match(/^#{1,6}\s+\[?(\d{4}-\d{2}-\d{2})(?:\]|\b)/) ||
      t.match(/^\|\s*(\d{4}-\d{2}-\d{2})\s*\|/)
    if (!m || m[1] > today) continue
    if (m[1] >= latest.date) latest = { date: m[1], line: t }
  }
  return latest
}

function silentCommitIssues(eng) {
  const slug = path.basename(path.dirname(eng))
  const workspaces = readRegistry().filter(r => r.slug === slug).map(r => r.workspace)
  if (!workspaces.length) return []
  const entry = latestDeliveryEntry(readClean(eng, 'delivery.md'))
  const lastDelivery = entry.date
  const out = []
  for (const ws of workspaces) {
    let st
    try { st = fs.statSync(ws) } catch (_) { continue }
    if (!st.isDirectory()) continue
    // The memory folder is itself a git repo; never lint it as the client repo.
    if (path.resolve(ws) === path.resolve(eng) || path.resolve(ws) === path.dirname(path.resolve(eng))) continue
    if (sh('git rev-parse --is-inside-work-tree', ws) !== 'true') continue
    // Memory git knows the exact moment that entry was written; dates in the
    // file are day-grained and would miss a commit made later the same day.
    // Pickaxe on the entry text, not the file: a later status edit to
    // delivery.md must not become the cutoff and hide commits before it.
    const raw = entry.line
      ? gitLogHash(eng, ['-S', entry.line, '--', 'delivery.md'], '%cI')
      : ''
    // git --since is inclusive at second grain; a commit in the same second as
    // the receipt is the receipt's own work, not a silent one.
    const stamp = raw && !Number.isNaN(Date.parse(raw)) ? new Date(Date.parse(raw) + 1000).toISOString() : ''
    const since = stamp ? `--since="${stamp}"`
      : lastDelivery ? `--since="${lastDelivery} 23:59:59"`
        : "--since='30 days ago'"
    const commits = sh(`git log ${since} --format=%h -- .`, ws).split('\n').filter(Boolean).length
    if (!commits) continue
    const where = path.basename(ws)
    out.push(
      lastDelivery
        ? `${commits} commit(s) in ${where} since the last delivery line (${lastDelivery}) - code moved, ledger did not; log the receipt or say why nothing shipped`
        : `${commits} commit(s) in ${where} in 30d and delivery.md has no dated line - code moved, ledger did not; fde log delivery "slice | bucket | promised | measured | accepted | evidence | rollback"`
    )
  }
  return out
}

// Deterministic fieldbook hygiene - shared by doctor + session TRIAGE.
// Silent when clean OR brand-new (no dated work yet). Never auto-rewrites.
// High-value moments: week-start (via triage), ship/close, after real work accrues.
function successContractIssues(success) {
  const issues = []
  const text = stripTemplateNoise(String(success || ''))
  const checks = []
  let active = -1
  for (const line of text.split('\n')) {
    const header = line.match(/^(?:\*\*)?(?:Done when|Acceptance check)(?:\s*\([^\n)]*\))?:(?:\*\*)?[^\S\n]*(.*)$/i)
    if (header) { checks.push(header[1].trim()); active = checks.length - 1; continue }
    if (/^#{1,6}\s|^\*\*[^*]+:/.test(line)) { active = -1; continue }
    if (active !== -1 && line.trim()) checks[active] += ` ${line.trim()}`
  }
  const observable = checks.some(check => {
    // This is a lint check, not a semantic proof. Explicit fields let any
    // domain describe its test without depending on a vocabulary of verbs.
    const target = /(?:\b(?:within|under|at most|at least|exactly|zero|no missing|no duplicate|all|every|none|true|false|pass|fail|http)\b|[<>=]|\b\d+\s*(?:of|out of|\/)\s*\d+\b|\d\s*%)/i
    const vague = /\b(?:tbd|unknown|to be defined|improve|better|satisfactory|as expected|works well)\b/i
    if (vague.test(check)) return false
    const explicit = check.match(/(?:^|\s)(?:-\s*)?Input:\s*(.+?)\s+(?:-\s*)?Pass when:\s*(.+)$/i)
    if (explicit) return explicit[1].trim().length > 3 && target.test(explicit[2])
    const stimulus = /\b(?:test|drill|replay|runs?|request|sample|given|when|simulate|inject|compare|restore|verified|observed|measured)\b/i.test(check)
      || /^\d+\s+[a-z]/i.test(check)
    const result = /\b(?:returns?|rejects?|matches?|equals?|arrives?|alerts?|restores?|passes?|fails?|contains?|produces?|shows?|remains?|receives?|observe)\b/i.test(check)
      || /\b(?:zero|no duplicate|no missing)\s+[a-z]/i.test(check)
    return stimulus && result && target.test(check)
  })
  if (!observable) issues.push('success.md needs a binary acceptance check: the wording was not recognized as a test/input and observable pass/fail result under **Done when:** or **Acceptance check:**. Use Input: and Pass when: for a domain-specific check; this lint does not prove readiness')
  const signerLine = ((text.match(/^\*\*Stakeholder who signs off:\*\*[^\S\n]*(.*)$/m) || [])[1] || '').replace(/\[source:[^\]]+\]/gi, '').trim()
  // A named primary signer may be followed by responsibilities or another
  // signer's role. Preserve the full record; validate only the leading name.
  const signer = (signerLine.match(/^((?:[A-Z]\.|[A-Z][\w'-]+)(?:\s+(?:[A-Z]\.|[A-Z][\w'-]+)){0,2})(?=\s*(?:[.,;:]|\(|[-\u2013\u2014]\s|$))/) || [])[1] || ''
  if (!looksLikePersonName(signer) || /\b(?:pending|unknown|tbd|nobody|none|unassigned|unconfirmed)\b/i.test(signer)) issues.push('success.md needs a named customer-side signer under **Stakeholder who signs off:**; a team, role, or pending name is not authority')
  return issues
}

// The ship / outcome / close checks, for a given phase. doctor reads them for
// the phase in context.md; `fde log phase close` reads them for the phase it is
// about to set, and refuses while any remain (--force moves on).
function phaseGateIssues(eng, phase, openRisks = countOpenRisks(eng)) {
  const issues = []
  // Open, owned risks are normal mid-ship (triage already shows the count every
  // session). The gate is close: nothing still live when you call the embed done.
  if (phase === 'close' && openRisks > 0) {
    issues.push(
      `phase is close with ${openRisks} open risk(s) - retire, hand off, or move still-live ones before calling the embed done`
    )
  }
  if ((phase === 'close' || phase === 'ship') && !hasValueBucket(eng)) {
    issues.push(
      `phase is ${phase} with no value bucket (cost-save | risk-mitigation | revenue-uplift) in success.md or delivery value ledger`
    )
  }
  // Outcome sits between ship and close: the readout is where an unaccepted
  // number does the most harm, so the acceptance gap stays visible there too.
  if (phase === 'ship' || phase === 'outcome' || phase === 'close') {
    const value = claimedValueRows(eng, { perBucket: phase === 'close' })
    if (value.claimed) {
      if (value.allNamed) issues.push(
        `${value.claimed} value ledger row(s) accepted by ${value.unsourcedNames.join(', ')} but the acceptance has no source - log it again with [source: who, date] so the acceptance is evidence, not a claim`
      )
      else issues.push(
        `${value.claimed} value ledger row(s) measured but not accepted by anyone on the customer side${phase === 'close' ? ' in a value bucket with no accepted row' : ''}${value.columnMissing ? ' (no "Accepted by" column)' : ''} - a number only we agree with is claimed, not delivered; name who signed off in delivery.md`
      )
    }
  }
  // A NO-SHIP verdict blocks by itself: an eval was run, so AI is in scope,
  // whatever words the rest of the record uses.
  const evalState = (phase === 'close' || phase === 'ship') ? evalVerdictState(eng) : null
  const verdict = evalState ? evalState.latest : null
  // When the record is unclear, the check refuses: a run dated in the future,
  // or a verdict that is not SHIP and not provably older than the SHIP.
  for (const p of evalState ? evalState.problems : []) {
    issues.push(p.kind === 'future'
      ? `phase is ${phase} but an eval run in ${p.v.where} is dated ${p.v.date} ("${p.v.line}") - eval run dated in the future; record the run on the day it ran, or pass --force`
      : p.kind === 'critical'
      ? `phase is ${phase} but "${p.v.line}" in ${p.v.where} shows ${p.v.n === null ? 'an unreadable count of' : p.v.n} critical fail(s) in an eval run that is not provably older than the SHIP verdict - fix and re-run the eval (fde log eval records it), or pass --force`
      : `phase is ${phase} but the eval verdict "${p.v.line}" in ${p.v.where} is not provably older than the SHIP verdict - give both runs a dated heading (YYYY-MM-DD) so the order is clear, or remove the stale verdict, or pass --force`)
  }
  if (evalState && evalState.problems.length) {
    // Refused above; the receipt checks below assume a clear SHIP.
  } else if ((phase === 'close' || phase === 'ship') && latestEvalVerdict(eng) === 'NO-SHIP') {
    issues.push(
      `phase is ${phase} but the latest eval verdict in ${verdict.where} is NO-SHIP ("${verdict.line}") - fix the failing cases and re-run the eval to a SHIP verdict before green ship/close`
    )
  } else if (verdict && verdict.value === 'OTHER') {
    // Fail closed: any verdict word other than SHIP is not a pass.
    issues.push(`phase is ${phase} but the latest eval verdict in ${verdict.where} is "${verdict.line}", not SHIP${verdict.conditional ? ' - a conditional verdict is not a pass' : ''} - write exactly **Verdict:** SHIP or **Verdict:** NO-SHIP (fde log eval writes it), or pass --force`)
  } else if ((phase === 'close' || phase === 'ship') && !verdict && engagementTouchesAI(eng) && fs.existsSync(path.join(eng, 'evals.md'))) {
    // Golden rows or a run date alone are not a receipt: only a verdict line is.
    issues.push(`phase is ${phase} with AI in scope but evals.md has no eval verdict - record the run with fde log eval --verdict SHIP|NO-SHIP --golden P/T --threshold X --critical N, or pass --force.${aiScopeHint(eng)}`)
  } else if ((phase === 'close' || phase === 'ship') && latestEvalVerdict(eng) === 'SHIP' && evalReceiptBlockers(eng).length) {
    for (const b of evalReceiptBlockers(eng)) {
      issues.push(b === 'nonstandard'
        ? `phase is ${phase} under a SHIP verdict but the eval receipt is not in the standard format; add 'Critical fails: N' and 'Golden: P/T (threshold: X)' lines (see eval-pack.md), or pass --force`
        : b === 'unreadable'
        ? `phase is ${phase} but the eval receipt shows a SHIP verdict and fde cannot read the critical-fail count - write it as a number (Critical fails: 0), or pass --force`
        : `phase is ${phase} but the eval receipt shows ${b} under a SHIP verdict - eval-pack.md allows SHIP only with zero critical fails and the agreed threshold met; fix and re-run the eval`)
    }
  } else if ((phase === 'close' || phase === 'ship') && engagementTouchesAI(eng) && !hasEvalReceipt(eng)) {
    issues.push(
      `phase is ${phase} with AI in scope but no eval receipt (evals.md Verdict or delivery Eval / Ship receipts) - required before green ship/close` +
      // init leaves evals.md out on purpose (copy-on-use), so say how to start it.
      (fs.existsSync(path.join(eng, 'evals.md')) ? '' : '; run the eval, then create evals.md with fde log eval --verdict SHIP|NO-SHIP --golden P/T --threshold X --critical N') +
      `.${aiScopeHint(eng)}`
    )
  }
  // close.md: every value bucket in the ledger needs an accepted row, an
  // unmeasured one too, and a ledger with no rows has nothing accepted at all.
  if (phase === 'close') {
    const gap = unacceptedValueBuckets(eng)
    if (gap.noRows) issues.push('the value ledger in delivery.md has no rows - close needs at least one row accepted by someone on the customer side')
    else if (gap.buckets.length) issues.push(`${gap.buckets.length} value bucket(s) in the delivery.md ledger have no ${gap.allNamed ? 'sourced acceptance' : 'accepted row'} (${gap.buckets.join(', ')}) - close needs a customer-side acceptance in each bucket`)
  }
  if (phase === 'close') issues.push(...closeRecordChecks(eng).issues)
  return issues
}

// close.md exit checks the records can answer cheaply: unrevoked access in
// handoff.md, empty Ship receipts after a ship phase, an untested kill switch or
// rollback drill in runbook.md. A missing file or section is a hint, not a block.
function closeRecordChecks(eng) {
  const issues = [], hints = []
  const handoff = readClean(eng, 'handoff.md')
  if (!handoff.trim()) hints.push('no handoff.md - close.md asks for an ## Access table with each grant and the check that shows it is revoked')
  else {
    // The exit access table lives under ## Access (close.md); grants and
    // credentials sections count too. Every row there is a grant the FDE holds.
    const lines = stripTemplateNoise(handoff).split('\n')
    const bodies = []
    let cur = null
    for (const l of lines) {
      const h = l.trim().match(/^#{1,6}\s+(.*)$/)
      if (h) { cur = /\b(?:access|grants?|credentials?)\b/i.test(h[1]) ? [] : null; if (cur) bodies.push(cur); continue }
      if (cur) cur.push(l)
    }
    const tables = bodies.flatMap(b => parseMdTables(b.join('\n')))
    if (!tables.length) hints.push('handoff.md has no access table under ## Access - list each grant the FDE holds, who revokes it and the check that should now fail')
    // Giving the receiving team its own access is handover work, not FDE access left open.
    const handover = /\b(?:give|grant|provision|set up|add|onboard)\b.{0,60}\b(?:receiving team|successor|customer team|their team|new owner|operators?)\b|\b(?:receiving team|successor)\b.{0,40}\baccess\b/i
    let n = 0
    const open = []
    for (const t of tables) {
      // A status or revocation column decides when there is one; else the row.
      const statusCols = t.headers.map((h, i) => /status|state|\brevoked\b|revocation/i.test(h) ? i : -1).filter(i => i !== -1)
      for (const r of t.rows) {
        if (handover.test(r.join(' '))) continue
        const status = (statusCols.length ? statusCols.map(i => r[i] || '') : r).join(' ')
        if (!accessClearlyRevoked(status)) { n++; open.push(`"${clipLine(masking.mask(`| ${r.join(' | ')} |`), 70)}"`) }
      }
    }
    if (n) issues.push(`${n} access or grant row(s) in handoff.md still open or unrevoked (${open.slice(0, 3).join('; ')}${n > 3 ? '; ...' : ''}) - revoke each and record the check that now fails before close`)
  }
  const delivery = readClean(eng, 'delivery.md')
  // The same row validator log delivery, debrief, ingest and accept use.
  const loggedKeys = inexplicitRowKeys(eng)
  const ledgerRows = parseValueLedger(eng, { decisions: false }).rows
  const badRows = ledgerRows.map(r => ({ r, issue: ledgerRowIssue([r.slice, r.bucket, r.promised, r.measured, r.accepted, r.evidence, r.rollback], { measuredAt: rowMeasuredAt(ledgerRows, r, loggedKeys) }) })).filter(x => x.issue)
  for (const { r, issue } of badRows.slice(0, 3)) issues.push(`value ledger row "${clipLine(masking.mask(r.slice || ''), 40)}" in delivery.md: ${issue} - fix the row before close`)
  const receipts = sectionBodies(delivery, 'Ship receipts')
  if (!receipts.length) hints.push('delivery.md has no ## Ship receipts section - record the audit and eval receipt for each shipped slice')
  else if (shipPhaseLogged(eng) && !receipts.some(b => valueLedgerRowCount(b))) {
    issues.push('a ship phase was logged but the Ship receipts table in delivery.md is empty - record the audit and eval receipt for the shipped path before close')
  }
  // The runbook skill proposes its guide into handoff.md, so the runbook, kill
  // switch, rollback and drill sections there count with runbook.md.
  // A rollback.md drill report in .fde/ counts as well.
  // rollback.md (the method) records the drill report in delivery.md too:
  // its drill, rollback and kill switch sections, and log entries that state
  // a drill result, count with the same rules.
  const runbookFiles = [['runbook.md', readClean(eng, 'runbook.md')], ['handoff.md', handoffRunbookSections(handoff)], ['rollback.md', readClean(eng, 'rollback.md')], ['delivery.md', deliveryDrillRecords(readClean(eng, 'delivery.md'))]].filter(([, t]) => t.trim())
  // Each file is cleaned on its own, so the line where each file starts in
  // the joined text is known: an undated FAIL is judged in its own file.
  const cleaned = runbookFiles.map(([f, t]) => [f, stripTemplateNoise(t)])
  const runbook = cleaned.map(([, t]) => t).join('\n\n')
  const fileStarts = []
  for (let n = 1, i = 0; i < cleaned.length; n += cleaned[i][1].split('\n').length + 1, i++) fileStarts.push([n, cleaned[i][0]])
  const fileOf = pos => (fileStarts.filter(([n]) => n <= pos).pop() || [0, ''])[1]
  const runbookWhere = runbookFiles.length > 1 ? `${runbookFiles.map(([f]) => f).join(' and ')} have` : `${(runbookFiles[0] || ['runbook.md'])[0]} has`
  // close.md needs a passed, dated rollback drill whenever the record names a
  // rollback (a section or a procedure) or the engagement reached ship.
  let rollbackPassed = false, rollbackNamed = false
  // The latest kill switch drill line when it failed: ship warns on it.
  let ksFailLine = '', rbFailLine = ''
  if (!runbook.trim()) hints.push('no runbook.md or runbook section in handoff.md - record the kill switch and rollback drill as verified, failed or untested')
  else {
    // A drill line claims a status (drill, tested, rehearsed, pending, an empty
    // status...). It passes only as the standard rehearsed line.
    const drill = l => /\b(?:kill[- ]?switch|rollback|roll back)\b/i.test(l) &&
      (/\b(?:drill(?:ed)?|test(?:ed)?|untested|rehears\w*|verif\w*|unverified|status|pending|tbd|unknown|not run)\b/i.test(l) || /:\s*\|?\s*$/.test(l.trim()))
    // A drill report in the rollback.md format (## Rollback drill - <date>,
    // then Result: PASS / FAIL / PARTIAL) is judged as one report: it passes
    // with a date and Result: PASS, or the standard rehearsed line, and covers
    // only the drill its heading names.
    // A passed rehearsal covers a drill only when it names it: rollback (roll
    // back, revert) for rollback, kill switch (flag off) for the kill switch,
    // on the line or in the heading of its section. A standard line with no
    // subject covers nothing.
    // Only lines that claim a drill status count as drills. A how-to line
    // ("Kill switch: set flag off") or a plain rollback description is exempt
    // when a passed drill of its kind is on record, and blocks otherwise.
    // The kill switch status that counts is the latest one, by date when every
    // status has one, else by position: a newer FAIL undoes an older pass.
    // "flag off" names the kill switch on a passed line only; how-to text such
    // as "Rollback method: feature flag off" does not make a kill switch line.
    const killSwitch = l => /\bkill[- ]?switch\b/i.test(l)
    const ksCovered = l => killSwitch(l) || /\bflag off\b/i.test(l)
    const rollbackSubject = l => /\b(?:rollback|roll back|revert\w*)\b/i.test(l)
    const FAILED_RE = /\b(?:fail|fails|failed|failure|broken|no-?go|unsuccessful|partial(?:ly)?)\b|did\s*(?:not|n't)\s+(?:pass|work|complete|stop|switch|roll)/i
    const plainRollback = []
    const ksNeeds = []
    const ksEvents = []
    // Rollback drills follow the same rule: the latest event decides.
    const rbEvents = []
    const subjectless = []
    let passedDrill = false
    const untested = []
    let report = null
    // A "## Kill switch" or "## Rollback" section gives its lines a subject.
    let section = null
    // The drill date: the date in "rehearsed by <name> on <date>" first (a log
    // entry also carries the day it was logged), else the first date.
    // Any date form the gates read: 2026-12-15, 15 Dec 2026, Dec 15, 2026.
    const dateOf = x => {
      const on = String(x).match(new RegExp(`\\brehearsed by\\b.*?\\bon\\s+(${ANY_DATE_RE.source})`, 'i'))
      return (on && parseAnyDate(on[1])) || parseAnyDate(x)
    }
    let pos = 0
    const endReport = () => {
      if (report) {
        // Quote the Result line of a failed report, not its heading.
        const ev = { pos: report.pos, date: dateOf(report.heading), pass: Boolean(report.dated && report.pass), line: report.resultLine || report.heading, key: report.resultLine || report.heading }
        if (rollbackSubject(report.heading)) rbEvents.push(ev)
        if (killSwitch(report.heading)) ksEvents.push(ev)
      }
      report = null
      if (section && section.ks && !section.done) ksNeeds.push(section.heading)
      section = null
    }
    // A pointer to the drill log ("(drill below)", "(see drill log)") is not
    // a drill event: only a line that states a rehearsal or a result is.
    for (const raw of stripTemplateNoise(runbook).split('\n')) {
      const l = raw.replace(DRILL_REFERENCE_RE, ' ')
      const t = l.trim()
      pos++
      if (/^#{1,6}\s/.test(t)) {
        endReport()
        if ((killSwitch(t) || rollbackSubject(t)) && /\bdrill\b/i.test(t)) {
          report = { heading: t, dated: pastDated(t), pass: false, pos }
          continue
        }
        if (killSwitch(t) || rollbackSubject(t)) {
          section = { heading: t, ks: killSwitch(t), rb: rollbackSubject(t), done: false }
          if (drillClearlyDone(t)) {
            section.done = true
            if (section.ks) ksEvents.push({ pos, date: dateOf(t), pass: true, line: t })
            if (section.rb) rbEvents.push({ pos, date: dateOf(t), pass: true, line: t })
          }
          continue
        }
      }
      if (report) {
        const field = t.match(/^(?:[-*+]\s+)?(?:\*\*)?(result|outcome|date)(?:\*\*)?:(?:\*\*)?\s*(.*)$/i)
        if (field && /^date$/i.test(field[1]) && pastDated(field[2])) report.dated = true
        else if (field) { report.pass = /^pass\s*$/i.test(field[2].replace(/\*\*|__|`/g, '').trim()); report.resultLine = t }
        else if (drillClearlyDone(t)) {
          report.pass = true; report.dated = true
          if (ksCovered(t)) ksEvents.push({ pos, date: dateOf(t), pass: true, line: t })
          if (rollbackSubject(t)) rbEvents.push({ pos, date: dateOf(t), pass: true, line: t })
        } else if ((killSwitch(t) || rollbackSubject(t)) && (drill(t) || FAILED_RE.test(t))) {
          // A drill status line of its own inside the report (a log entry
          // appended below it) is its own event, judged by its own date.
          if (killSwitch(t)) ksEvents.push({ pos, date: dateOf(t), pass: false, line: t })
          else rbEvents.push({ pos, date: dateOf(t), pass: false, line: t })
        } else if (killSwitch(t)) ksNeeds.push(t)
        continue
      }
      if (/^#{1,6}\s/.test(t) || /^\|?[\s:|-]+\|?$/.test(t) || !t) continue
      const isKs = killSwitch(l) || Boolean(section && section.ks && !rollbackSubject(l))
      const isRb = rollbackSubject(l) || Boolean(section && section.rb && !killSwitch(l))
      if (drillClearlyDone(l)) {
        const coversKs = isKs || ksCovered(l)
        if (!coversKs && !isRb) { subjectless.push(t); continue }
        if (isRb) rbEvents.push({ pos, date: dateOf(t), pass: true, line: t })
        if (coversKs) { ksEvents.push({ pos, date: dateOf(t), pass: true, line: t }); if (section && section.ks) section.done = true }
        continue
      }
      const claims = drill(l) || FAILED_RE.test(l)
      if (isKs && claims) ksEvents.push({ pos, date: dateOf(t), pass: false, line: t })
      if (isRb && !isKs && claims) rbEvents.push({ pos, date: dateOf(t), pass: false, line: t })
      else if (isKs && !claims && killSwitch(l)) ksNeeds.push(t)
      // A procedure line under a Rollback heading ("Redeploy the previous
      // image") is a rollback procedure too.
      else if (!isKs && !claims && (rollbackSubject(l) || (section && section.rb))) plainRollback.push(t)
    }
    endReport()
    // A pass and a fail on the same day, in any file, is unclear: the fail wins.
    // The latest dated event decides by date, wherever it sits. An undated
    // FAIL has no date to compare. A dated PASS clears it when it follows it
    // in the same file, or, in any file, when the memory history shows the
    // PASS was recorded after the FAIL and is dated on or after the day the
    // FAIL was recorded (fde log drill --date <today> does this). Otherwise
    // the order is unclear, so it still blocks.
    const added = new Map()
    const addedAt = e => {
      const file = fileOf(e.pos), text = String(e.key || e.line || '').replace(/^[-*+]\s+/, '').trim()
      const k = `${file}\u0000${text}`
      // The commit that wrote the current copy of the line itself (for a
      // report, its Result line, not its heading); null when unsure.
      if (!added.has(k)) added.set(k, introducedIn(eng, file, text))
      return added.get(k)
    }
    const recordedAfter = (d, u) => {
      const a = addedAt(u), b = a && addedAt(d)
      return Boolean(a && b && a.hash !== b.hash && gitIsAncestor(eng, a.hash, b.hash) && d.date >= a.day)
    }
    const latestOf = events => {
      const dated = events.filter(e => e.date).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.pass !== b.pass ? (a.pass ? -1 : 1) : a.pos - b.pos)
      const undated = events.filter(e => !e.date).sort((a, b) => a.pos - b.pos)
      const top = dated[dated.length - 1] || null
      const open = undated.filter(u => u.pass || !dated.some(d => d.pass && ((d.pos > u.pos && fileOf(d.pos) === fileOf(u.pos)) || recordedAfter(d, u))))
      const below = open.filter(e => !e.pass || !top || e.pos > top.pos)
      return below.length ? below[below.length - 1] : top
    }
    const latestRb = latestOf(rbEvents)
    if (latestRb && latestRb.pass) passedDrill = true
    if (latestRb && !latestRb.pass) untested.push(latestRb.line)
    const latestKs = latestOf(ksEvents)
    const ksPassed = Boolean(latestKs && latestKs.pass)
    if (latestKs && !latestKs.pass && latestKs !== latestRb) untested.push(latestKs.line)
    if (!ksPassed) untested.push(...ksNeeds)
    if (!passedDrill) untested.push(...plainRollback)
    rollbackPassed = passedDrill
    rollbackNamed = Boolean(plainRollback.length || rbEvents.length || /^#{1,6}\s.*\b(?:rollback|roll back|revert\w*)\b/im.test(runbook))
    ksFailLine = latestKs && !latestKs.pass ? latestKs.line : ''
    rbFailLine = latestRb && !latestRb.pass ? latestRb.line : ''
    if (untested.length) {
      const named = untested.slice(0, 3).map(u => `"${clipLine(masking.mask(u.replace(/^[-*+]\s+/, '')), 70)}"`).join('; ')
      // Name the drill that is missing and the command that records it.
      const rbMissing = !passedDrill && (Boolean(latestRb) || plainRollback.length > 0)
      const ksMissing = !ksPassed && (Boolean(latestKs) || ksNeeds.length > 0)
      const missing = [rbMissing && 'no passed rollback drill on record', ksMissing && 'no passed kill switch drill on record'].filter(Boolean)
      const writers = [rbMissing && 'fde log drill rollback --by "<name>" --result PASS', ksMissing && 'fde log drill kill-switch --by "<name>" --result PASS'].filter(Boolean)
      // An undated FAIL: name it and the writer call that clears it.
      const today = new Date().toISOString().slice(0, 10)
      const undatedFailHint = [[latestRb, 'rollback'], [latestKs, 'kill-switch']]
        .filter(([e], i) => e && !e.pass && !e.date && FAILED_RE.test(e.line) && (i === 0 || e !== latestRb))
        .map(([e, kind]) => `; the FAIL "${clipLine(masking.mask(String(e.line).replace(/^[-*+]\s+/, '')), 70)}" has no date - fde log drill ${kind} --by "<name>" --result PASS --date ${today} clears it`).join('')
      issues.push(`${runbookWhere} ${untested.length} kill switch or rollback drill line(s) (${named}${untested.length > 3 ? '; ...' : ''}): ${missing.join('; ') || 'no passed drill on record'}${undatedFailHint} - rehearse it with the receiving team, then run ${writers.join(' and ') || 'fde log drill rollback|kill-switch --by "<name>" --result PASS'} (or write ${DRILL_FORMS}, or a rollback.md drill report with a date and Result: PASS); a kill switch needs its own line`)
      if (subjectless.length) issues.push(`${runbookWhere} a rehearsed line that names no drill ("${clipLine(masking.mask(subjectless[0].replace(/^[-*+]\s+/, '')), 60)}") - it covers nothing; name the drill on it: "Rollback: rehearsed by ..." or "Kill switch: rehearsed by ..."`)
    }
  }
  // Fail closed: a rollback section with no line to quote, or a ship phase
  // with no rollback record at all, still needs the drill.
  if (!rollbackPassed && !issues.some(i => /kill switch or rollback drill line/.test(i)) && (rollbackNamed || shipPhaseLogged(eng))) {
    issues.push(`${rollbackNamed ? `${runbookWhere} a rollback section` : 'a ship phase was logged'} but no passed rollback drill on record - rehearse the rollback with the receiving team, then run fde log drill rollback --by "<name>" --result PASS (or write \`Rollback: rehearsed by <name> on <YYYY-MM-DD>: PASS\`, or a rollback.md drill report with a date and Result: PASS)`)
  }
  return { issues, hints, ksFailLine, rbFailLine }
}

// The drill records in delivery.md: sections headed drill, rollback, roll
// back, revert or kill switch (a drill report), and log entries anywhere
// (dated or "[undated]") that state a drill result. The value ledger's Rollback column is a plan,
// not a drill, and is not read.
// The sections and the entries keep their order in delivery.md: an undated
// FAIL is cleared only by a PASS below it, so a PASS above it must stay above.
// Each run of entries gets its own heading, so no entry reads as part of a
// drill report.
function deliveryDrillRecords(delivery) {
  const SECTION_RE = /\b(?:kill[- ]?switch|rollback|roll back|revert\w*|drill\w*|recover\w*)\b/i
  const blocks = []
  let cur = null, level = 0, entries = null
  let inSection = false, entryLevel = 0
  for (const l of stripTemplateNoise(delivery || '').split('\n')) {
    const h = l.trim().match(/^(#{1,6})\s+(.*)$/)
    // Sections: the same choice handoffRunbookSections makes.
    if (h && (!cur || h[1].length <= level)) {
      cur = SECTION_RE.test(h[2]) ? [l] : null
      level = h[1].length
      if (cur) { blocks.push(cur); entries = null }
    } else if (cur) cur.push(l)
    if (h && (!inSection || h[1].length <= entryLevel)) { inSection = /\b(?:kill[- ]?switch|rollback|roll back|revert\w*|drill)\b/i.test(h[2]); entryLevel = h[1].length; continue }
    // Dated and "[undated]" entries both count: an undated FAIL is still a FAIL.
    if (inSection || !LOG_ENTRY_RE.test(l)) continue
    // A log entry: drop the trailing source or claim tags, keep the line.
    const t = l.replace(/(?:\s*\[(?:source|claim|unsourced)[^\]]*\])+\s*$/i, '')
    if (!(/\b(?:kill[- ]?switch|rollback|roll back|revert\w*)\b/i.test(t) && (/\brehears|\bdrill/i.test(t)))) continue
    if (!entries) { entries = ['## Delivery log drill entries']; blocks.push(entries) }
    entries.push(t)
  }
  return blocks.map(b => b.join('\n')).join('\n\n')
}

// Sections of handoff.md headed runbook, kill switch, rollback or drill, each
// with its heading so a drill report keeps its date.
// The headings the handoff, runbook and rollback methods name for drills and
// recovery: Runbook, Operating guide, Kill switch, Rollback, Drill (log),
// Recovery, Deploy and recover, Known failure modes.
const DRILL_HEADING_RE = /\b(?:runbook|operating guide|kill[- ]?switch|rollback|roll back|revert\w*|drill\w*|recover\w*|failure modes?)\b/i
function handoffRunbookSections(handoff, headingRe = DRILL_HEADING_RE) {
  const out = []
  let cur = null, level = 0
  for (const l of stripTemplateNoise(handoff || '').split('\n')) {
    const h = l.trim().match(/^(#{1,6})\s+(.*)$/)
    if (h && (!cur || h[1].length <= level)) {
      cur = headingRe.test(h[2]) ? [l] : null
      level = h[1].length
      if (cur) out.push(cur)
      continue
    }
    if (cur) cur.push(l)
  }
  return out.map(b => b.join('\n')).join('\n\n')
}

// Revoked, removed or closed, with a date or evidence, and not a request,
// a plan or a negation. Anything else is still open (close.md: a revocation
// request is not revocation).
// A date counts as evidence only when it is today or earlier (UTC): a future
// "tested 2027-03-01" is a plan, not a result.
// Any date form the gates read (2026-12-15, 15 Dec 2026, Dec 15, 2026).
const datesIn = text => (String(text || '').match(ANY_DATE_RE) || []).map(parseAnyDate).filter(Boolean)
function pastDated(text) {
  const today = new Date().toISOString().slice(0, 10)
  return datesIn(text).some(d => d <= today)
}
function futureDatedOnly(text) {
  return datesIn(text).length > 0 && !pastDated(text)
}
// A negation next to the status word: "verified: no", "tested? no", "revoked - false", "✗".
const NEGATED_STATUS_RE = /\b(?:tested|verified|drilled|rehearsed|revoked|removed|closed|deleted|disabled|deactivated)\b\s*[?:=\-\u2013\u2014]*\s*\(?\s*(?:no(?=\s*(?:[,.;:()!]|\d{4}-\d{2}-\d{2}|$))|not|false|failed)\b|\b(?:no|not|false|failed)\s*[:\-\u2013\u2014]?\s*(?:tested|verified|drilled|rehearsed|revoked|removed)\b|✗|❌/i

function accessClearlyRevoked(text) {
  const t = String(text || '')
  if (!/\b(?:revoked|removed|closed|deleted|disabled|deactivated)\b/i.test(t)) return false
  if (NEGATED_STATUS_RE.test(t)) return false
  // A word for a current open state wins over a past revocation in the same cell.
  if (/\b(?:active|open|enabled|re-?enabled|not|unrevoked|requested|request|awaiting|pending|still|to be|will be|planned|scheduled)\b/i.test(t)) return false
  if (futureDatedOnly(t)) return false
  return pastDated(t) || /\[source:|\b(?:check|verified|confirmed|fails?|denied|401|403)\b/i.test(t)
}
// A drill passes only on the standard line, bold or code marks allowed, after
// an optional label: "Kill switch: rehearsed by Mei Chen on 2026-12-14: PASS".
// The date must not be in the future. Any other wording is untested.
const DRILL_STANDARD = 'rehearsed by <name> on <YYYY-MM-DD>: PASS'
const DRILL_REFERENCE_RE = /\(\s*(?:see\s+(?:the\s+)?)?(?:(?:rollback|kill[- ]?switch)\s+)?drills?(?:\s+(?:log|report|record|section)s?)?(?:\s+(?:below|above))?\s*\)|\bsee\s+(?:the\s+)?drill\s+(?:log|report|record|section)s?\b|\bdrills?(?:\s+(?:log|report|record)s?)?\s+(?:below|above)\b/gi
const DRILL_FORMS = '`Kill switch: rehearsed by <name> on <YYYY-MM-DD>: PASS` or `Rollback: rehearsed by <name> on <YYYY-MM-DD>: PASS` (fde log drill rollback --by "<name>" --result PASS writes the rollback line; fde log drill kill-switch the kill switch line)'
function drillClearlyDone(line) {
  // A trailing [source: ...] tag (a delivery log entry) is evidence, not text.
  const t = String(line || '').replace(/\*\*|__|`/g, '').trim().replace(/(?:\s*\[(?:source|claim|unsourced)[^\]]*\])+\s*$/i, '')
  // Anchored: an optional list marker, then an optional label that ends in a
  // colon, dash or comma, or a bare subject ("Kill switch rehearsed by ..."),
  // then the standard line to the end.
  // A trailing note after PASS is allowed ("PASS (with a manual cache clear)"),
  // unless it reports a failure. The date may take any form the gates read.
  const m = t.match(new RegExp(`^(?:(?:[-*+]|\\d+[.)])\\s+)?(?:(.*?)\\s*[:,\\-\\u2013\\u2014]\\s*|((?:kill[- ]?switch|rollback|roll[- ]back|revert)(?:\\s+drill)?)\\s+)?rehearsed by\\s+(\\S.*?)\\s+on\\s+(${ANY_DATE_RE.source})\\s*:\\s*PASS(?:\\s*\\(([^()]*)\\))?\\s*\\.?\\s*\\|?\\s*$`, 'i'))
  if (!m) return false
  const day = parseAnyDate(m[4])
  if (!day || day > new Date().toISOString().slice(0, 10)) return false
  if (m[5] && /\b(?:fail\w*|partial\w*|broken|unsuccessful|not|never|did\s*n[o']t|didn't|except|but)\b/i.test(m[5])) return false
  // A negation in front of "rehearsed" is not a pass: "not rehearsed by",
  // "never", "no", "un-rehearsed", "yet to be rehearsed by".
  const label = m[1] || m[2] || ''
  if (/\b(?:not|never|no|yet to be|un)\b(?:\s+(?:yet|been|ever|be))*\s*$/i.test(label) || /\b(?:not|never|yet to be)\b/i.test(label)) return false
  return true
}

// The current phase is ship or later, or the memory git log has a phase ship commit.
function shipPhaseLogged(eng) {
  if (['ship', 'outcome'].includes(canonicalPhase(parsePhase(readClean(eng, 'context.md'))))) return true
  try {
    const log = execFileSync('git', ['log', '--format=%s', '--', 'context.md'], {
      cwd: eng, encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'],
    })
    return /^phase (?:ship|build)$/m.test(log)
  } catch (_) { return false }
}

function collectDoctorIssues(eng, { readiness = false } = {}) {
  const issues = []
  const s = computeSignals(eng)
  // stripTemplateNoise: a dated example inside a template comment is not work.
  const datedBlob = stripTemplateNoise([
    readEng(eng, 'decisions.md'), readEng(eng, 'delivery.md'),
    readEng(eng, 'risks.md'), readEng(eng, 'stakeholders.md'),
  ].join('\n'))
  // "[undated]" entries are recorded work too.
  const hasDatedWork = /\[(?:\d{4}-\d{2}-\d{2}|undated)\]/.test(datedBlob)
  // Day-1 empty templates are not hygiene failures - nagging there trains people to ignore doctor.
  const fresh = !hasDatedWork && (s.phase === '?' || s.phase === 'unset') && !s.openRisks

  if (s.memoryWarn) issues.push(s.memoryWarn)
  // A memory file that is not a regular file (a stray directory, a socket)
  // reads as empty and rejects every append - doctor used to call that healthy.
  for (const f of Object.values(LOG_FILES).concat('context.md')) {
    const abs = path.join(eng, f)
    let st
    try { st = fs.lstatSync(abs) } catch (_) { continue }
    if (st.isSymbolicLink()) {
      issues.push(`${f} is a symlink - writes are refused; replace it with a real file inside .fde/`)
    } else if (!st.isFile()) {
      issues.push(`${f} is not a regular file - reads come back empty and every write fails; remove it and re-run any fde write`)
    }
  }
  // A dated next action is a promise with a deadline; flag it even on day 1.
  if (s.nextOverdue) issues.push(`next action is overdue (due ${s.nextDue}) - do it, or set a new date under ## Next action in context.md`)
  if (s.alsoNextOverdue.length) issues.push(`${s.alsoNextOverdue.length} "Also raised as next" line(s) in context.md overdue (due ${s.alsoNextOverdue.join(', ')}) - do it, or drop it`)
  if (fresh && !readiness) return issues

  if (s.phase === '?' || s.phase === 'unset') {
    if (hasDatedWork) {
      issues.push(`phase is unset but dated work exists - run: fde log phase <${PHASES.join('|')}>`)
    }
  }
  if (s.stale) issues.push(`trust signal is STALE (${s.signalAge}d) - reconfirm with fde log contact ... --signal`)
  if (!readOwner(eng)) issues.push('no .owner - run any write or: fde owner set you@firm.com')
  const gitHealth = memoryGitHealthy(eng)
  if (!gitHealth.ok) {
    if (gitHealth.reason === 'broken') {
      issues.push(
        'memory git is BROKEN (UNVERSIONED) - receipts are not tamper-evident; repair: mv .fde/.git .fde/.git.broken && re-run any fde write (or resume --init) to re-init the ledger'
      )
    } else if (gitHealth.reason === 'no-git-bin') {
      issues.push('git binary missing - engagement memory cannot be versioned (receipts stay dated, not tamper-evident)')
    } else {
      issues.push('memory not git-versioned - next write will init, or re-run resume --init')
    }
  }
  for (const file of REDACT_FILES) {
    const abs = path.join(eng, file)
    if (!fs.existsSync(abs)) continue
    const { unclosed, stray } = privateMarkerImbalance(readEng(eng, file))
    if (stray) {
      issues.push(`${file} has ${stray} unmatched </private> - text after it is PUBLIC; pair or delete the marker`)
    }
    if (unclosed) {
      issues.push(`${file} has ${unclosed} unclosed <private> - everything after it is sealed, including notes added later`)
    }
  }
  const { hasSource } = require('./lib/provenance')
  const unsourced = readClean(eng, 'decisions.md').split('\n').filter(line => /^[-*]\s*\[(?:\d{4}-\d{2}-\d{2}|undated)\]/.test(line.trim()) && !hasSource(line))
  if (unsourced.length) issues.push(`${unsourced.length} dated decision(s) remain CLAIM: source missing - add the actual meeting, transcript, email, or artifact reference; a log date is not evidence`)
  const success = readClean(eng, 'success.md')
  if (readiness || /^(plan|ship|outcome|close)$/.test(s.phase)) issues.push(...successContractIssues(success))
  if (readiness) {
    for (const a of openCriticalAssumptions(eng)) {
      issues.push(`CRITICAL assumption still OPEN blocks plan: "${clipLine(maskDisplay(a), 100)}" - test it or mark it TESTING / PARKED in assumptions.md`)
    }
  }
  if (!firstLine(success, 80)) issues.push('success.md has no stated done-definition - fill before plan/ship')
  const ctxMd = readClean(eng, 'context.md')
  if (!sectionBody(ctxMd, 'Next action', { lastNonEmpty: true })) {
    issues.push('no ## Next action in context.md - Monday morning has nothing to drive')
  } else if (countSections(ctxMd, 'Next action') > 1) {
    issues.push(
      'duplicate ## Next action headings in context.md - fill the first (template) section and remove extras; triage reads the last non-empty'
    )
  }
  issues.push(...phaseGateIssues(eng, s.phase, s.openRisks))
  if (s.phase === 'close' || s.phase === 'ship') {
    // An explicit 'AI in scope: no' is a clear declaration: no repo scan either.
    if (!engagementTouchesAI(eng) && aiScopeDeclared(eng) !== 'no') {
      const hit = workspaceAIHit(eng)
      if (hit) {
        issues.push(
          `the bound workspace calls a model (${hit.file}) but nothing in the record says AI is in scope - the eval gate is off; record it: fde log decision "AI in scope: …"`
        )
      }
    }
    issues.push(...silentCommitIssues(eng))
  }
  const dupes = findDuplicateOpenRisks(eng)
  if (dupes.length) {
    const sample = clipLine(maskDisplay((dupes[0][0] || '').replace(/\s+/g, ' ').trim()), 60)
    issues.push(
      `${dupes.length} duplicate open-risk cluster(s) (e.g. "${sample}${sample.length >= 60 ? '…' : ''}") - consolidate or retire echoes in risks.md`
    )
  }
  // Failure-path (exception-led operating map): required once past discover.
  // Land seeds; discover fills; plan+ without a real break→owner row is wallpaper.
  if (/^(plan|ship|outcome|close)$/.test(s.phase) && !hasOperatingMapContent(eng)) {
    issues.push(
      `phase is ${s.phase} with empty operating map - fill terrain.md ## Operating map (exception-led): break → who notices → workaround → evidence`
    )
  }
  // A second copy of a heading the gates read: they take the last filled one, so
  // the record is ambiguous rather than lost. Say so once, here.
  // Full heading names only: "Value" would also match "## Value ledger".
  for (const [file, heading] of [['terrain.md', 'Operating map'], ['delivery.md', 'Value ledger']]) {
    if (countSections(readClean(eng, file), heading) > 1) {
      issues.push(`duplicate ## ${heading} headings in ${file} - merge into one section; the gates read the last filled one`)
    }
  }
  const aliases = findAmbiguousStakeholders(eng).filter(c => !c.prefixOnly)
  if (aliases.length) {
    const sample = aliases[0].forms.slice(0, 3).join(' / ')
    issues.push(
      `${aliases.length} stakeholder identity cluster(s) (e.g. "${sample}") - same person under different names? consolidate in stakeholders.md`
    )
  }
  const reality = parseReality(readClean(eng, 'reality.md'), 220)
  if (reality.missing) issues.push(reality.missing)
  // Joined-record checks: links that only show once people, decisions,
  // ledger and domain map are read together. Unreadable shapes skip quietly;
  // the file checks above already report them.
  try { for (const gap of engagementGraph(eng).gaps) issues.push(gap.text) } catch (_) {}
  issues.push(...changeReviewIssues(eng))
  return issues
}

// True when ## Operating map has at least one real exception row (not the empty template).
// lastNonEmpty: an agent that appends a filled section leaves the empty template
// heading above it. Reading the first match called that work invisible.
function hasOperatingMapContent(eng) {
  const terrain = stripTemplateNoise(readClean(eng, 'terrain.md'))
  const body = sectionBody(terrain, 'Operating map', { lastNonEmpty: true })
  if (!body.trim()) return false
  const table = parseMdTable(body)
  if (table) {
    const exIdx = colIndex(table.headers, /exception|break/i)
    const idx = exIdx !== -1 ? exIdx : 0
    for (const row of table.rows) {
      const cell = (row[idx] || '').trim()
      if (cell && !/^unknown/i.test(cell)) return true
    }
  }
  for (const raw of body.split('\n')) {
    const t = raw.trim().replace(/^[-*]\s+/, '')
    if (!t || t.startsWith('#') || t.startsWith('|') || /^\*\*/.test(t)) continue
    if (t.length >= 8 && !/^unknown/i.test(t)) return true
  }
  return false
}

// Near-duplicate stakeholder forms sharing a first-name key (Denise vs Denise Chen).
function findAmbiguousStakeholders(eng) {
  const forms = []
  for (const { name } of stakeholderRows(readClean(eng, 'stakeholders.md'))) {
    if (name.length >= 2) forms.push(name)
  }
  for (const h of parseSignalHistoryEntries(eng)) {
    const name = displayNameFromSignalText(h.text)
    if (name && name.length >= 2 && !/^anon:/i.test(name)) forms.push(name)
  }
  const byKey = new Map()
  const fullOf = new Map()
  for (const name of forms) {
    const key = signalSubjectKey(name)
    if (!key || key.startsWith('anon:')) continue
    const norm = name.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
    if (!norm || norm.length < 2) continue
    if (!byKey.has(key)) byKey.set(key, new Set())
    byKey.get(key).add(norm)
    if (!fullOf.has(norm)) fullOf.set(norm, signalFullKey(name))
  }
  const clusters = []
  for (const [key, set] of byKey) {
    if (set.size < 2) continue
    // Prefer clusters where forms aren't just identical casing - already lowercased.
    // Require at least one multi-token form vs a shorter form (Denise / Denise Chen).
    const list = [...set]
    const hasLong = list.some(f => f.split(/\s+/).length >= 2)
    const hasShort = list.some(f => f.split(/\s+/).length === 1)
    if (hasLong && hasShort) {
      // A bare first name that matches two or more different full names
      // (Odile Frank, Odile Mbeki) cannot be merged into one: no hint.
      const fullNames = new Set(list.map(f => fullOf.get(f) || key).filter(k => k !== key))
      if (fullNames.size <= 1) clusters.push({ key, forms: list })
      continue
    }
    // Or two multi-token forms that share first token but differ later (Denise Chen / Denise C.)
    // Two different full names (Marek Oduya / Marek Lindqvist) are two people,
    // not an alias: only a form with no full last name, or two forms with the
    // same full-name key, make a cluster.
    if (list.length >= 2 && list.every(f => f.split(/\s+/).length >= 2)) {
      const fulls = list.map(f => fullOf.get(f) || key)
      if (fulls.some(k => k === key) || new Set(fulls).size < fulls.length) clusters.push({ key, forms: list })
    }
  }
  // "Ysolde Marchetti" and "Ysolde Marchetti-Rao": one full name extends the
  // other. That can be two people (a relative, a married name) or one: a hint
  // at most, never a doctor error.
  for (const c of clusters) {
    const multi = c.forms.every(f => f.split(/\s+/).length >= 2)
    const sorted = [...c.forms].sort((a, b) => a.length - b.length)
    c.prefixOnly = multi && sorted.slice(1).every(f => sorted.some(g => g !== f && f.startsWith(g) && /^[-\s]/.test(f.slice(g.length))))
    // A hyphenated surname part ("Solberg" / "Solberg-Nakamura") is a usual
    // way to name a different person: no hint at all.
    c.hyphenOnly = c.prefixOnly && sorted.slice(1).every(f => sorted.some(g => g !== f && f.startsWith(g) && /^-/.test(f.slice(g.length))))
  }
  return clusters
}

// Strip template comments / italic *(hints)* so doctor does not treat stubs as filled.
function stripTemplateNoise(md) {
  return String(md || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\*\([^)]*\)\*/g, '')
}

// Drop "**Label:** allowed · values" guidance lines. A receipt is a dated line or a
// table row - never a bold label - so template prose that *documents* a receipt must
// not satisfy the gate requiring one. hasOperatingMapContent already skips these.
function stripLegendLines(md) {
  return String(md || '').split('\n')
    .filter(l => !/^\s*\*\*[^*]+:\*\*/.test(l))
    .join('\n')
}

const VALUE_BUCKET_RE = /(cost[- ]?save|risk[- ]?mitigat|revenue[- ]?uplift)/i
const KNOWN_BUCKETS = ['cost-save', 'risk-mitigation', 'revenue-uplift']
// A ledger bucket must be one of the three value buckets the gates read.
function unknownBucketIssue(bucket) {
  const b = String(bucket || '').replace(/\*\*|__|`/g, '').trim()
  if (VALUE_BUCKET_RE.test(b)) return ''
  return `unknown value bucket "${clipLine(masking.mask(b), 40)}" - use one of: ${KNOWN_BUCKETS.join(', ')}`
}
// The dates a measurement states, with the end of a window: "over
// 2026-12-07..11" ends on 2026-12-11.
function measurementDates(text) {
  const t = String(text || '')
  const out = datesIn(t)
  for (const w of t.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\s*(?:\.\.|\bto\b|\u2013)\s*(\d{1,2})\b(?!\s*[-/]\d)/g)) {
    const end = `${w[1]}-${String(w[2]).padStart(2, '0')}-${String(w[4]).padStart(2, '0')}`
    if (isIsoDate(end)) out.push(end)
  }
  return out.sort()
}
// The explicit measurement date of a ledger row: the latest date its Measured
// cell states (the end of a window), else an explicit row date (--date or a
// notes date), else the latest date in its Evidence cell (the reported date).
// Never the day a row was logged: '' when none is stated.
function explicitMeasurementDate(measured, evidence, rowDate = '') {
  const m = measurementDates(measured)
  if (m.length) return m[m.length - 1]
  if (rowDate) return rowDate
  const e = measurementDates(evidence)
  return e.length ? e[e.length - 1] : ''
}
// One validator for a value ledger row: log delivery, debrief, ingest and
// accept use it before they write, and close uses it again. cells are in
// template order: slice, bucket, promised, measured, accepted by, evidence,
// rollback. measuredAt, when given, is the measurement date to check against.
function ledgerRowIssue(cells, { measuredDate = '', measuredAt = null } = {}) {
  const bucket = unknownBucketIssue(cells[1])
  if (bucket) return bucket
  const accepted = String(cells[4] || '')
  const acc = require('./lib/value-ledger').acceptanceName(accepted) ? (datesIn(accepted)[0] || '') : ''
  if (!acc) return ''
  const m = measuredAt !== null ? measuredAt : explicitMeasurementDate(cells[3], cells[5], measuredDate)
  return m && acc < m ? `the acceptance date ${acc} is before the measurement (${m}) it accepts - check the date; an acceptance cannot precede its measurement` : ''
}

function hasValueBucket(eng) {
  const success = stripTemplateNoise(readClean(eng, 'success.md'))
  const bucketLine = success.match(/\*\*Primary value bucket:\*\*\s*(.+)/i)
  if (bucketLine && VALUE_BUCKET_RE.test(bucketLine[1].trim())) return true
  if (!/\*\*Primary value bucket:\*\*/i.test(success) && VALUE_BUCKET_RE.test(success)) return true

  const ledger = stripLegendLines(stripTemplateNoise(sectionBody(readClean(eng, 'delivery.md'), 'Value ledger', { lastNonEmpty: true }) || ''))
  const table = parseMdTable(ledger)
  if (table) {
    const bIdx = colIndex(table.headers, /bucket/i)
    if (bIdx !== -1) {
      for (const row of table.rows) {
        const cell = String(row[bIdx] || '').trim()
        if (cell && VALUE_BUCKET_RE.test(cell)) return true
      }
    } else if (VALUE_BUCKET_RE.test(ledger)) {
      return true
    }
  } else if (VALUE_BUCKET_RE.test(ledger)) {
    return true
  }
  return false
}

// Shared classification keeps CLI, dashboard, and vault acceptance consistent.
const { PENDING_CELL_RE, valueState, evidenceSource, reconcileValueRows } = require('./lib/value-ledger')

function parseValueLedger(eng, { decisions = true } = {}) {
  // Last section with actual rows, not merely the last non-empty one: a template
  // copy appended below filled work is a header and a legend - text, but no
  // value - and it would otherwise shadow a real accepted row above it.
  const bodies = sectionBodies(readClean(eng, 'delivery.md'), 'Value ledger')
    .map(b => stripTemplateNoise(b || ''))
  const withRows = [...bodies].reverse().find(b => valueLedgerRowCount(b))
  const table = parseMdTable(withRows || [...bodies].reverse().find(Boolean) || '')
  if (!table) return { rows: [], columnMissing: false }
  const idx = {
    date: colIndex(table.headers, /^date$/i),
    slice: colIndex(table.headers, /slice/i),
    promised: colIndex(table.headers, /promised/i),
    measured: colIndex(table.headers, /measured/i),
    accepted: colIndex(table.headers, /accepted by/i),
    acceptanceStatus: colIndex(table.headers, /^acceptance status$/i),
    evidence: colIndex(table.headers, /evidence/i),
    bucket: colIndex(table.headers, /bucket/i),
    rollback: colIndex(table.headers, /rollback/i),
  }
  const cell = (row, i) => (i === -1 ? '' : String(row[i] || '').trim())
  const rows = []
  for (const row of table.rows) {
    const slice = cell(row, idx.slice)
    const promised = cell(row, idx.promised)
    const measured = cell(row, idx.measured)
    const accepted = cell(row, idx.accepted)
    if (!slice && !promised && !measured) continue
    const evidence = cell(row, idx.evidence)
    const acceptanceStatus = idx.acceptanceStatus === -1 ? undefined : cell(row, idx.acceptanceStatus)
    const state = valueState({ measured, accepted, acceptanceStatus, evidence })
    rows.push({ slice, promised, measured, accepted, acceptanceStatus, evidence, evidenceMissing: !evidenceSource(evidence), state, bucket: cell(row, idx.bucket), date: cell(row, idx.date), rollback: cell(row, idx.rollback), cells: table.headers.map((h, i) => [h, cell(row, i)]) })
  }
  if (decisions) {
    // A withdrawal decision goes after the table rows, unless the memory
    // history proves a same-day row of its slice (a re-acceptance) was written
    // after it: then it goes before that row, so the later event stays last.
    const raw = String(readEng(eng, 'delivery.md') || '').split('\n')
    const headers = rows.length ? rows[0].cells.map(c => c[0]) : null
    const rowKey = r => ledgerLineKey(headers, `| ${(r.cells || []).map(c => c[1]).join(' | ')} |`)
    const commitOf = r => {
      const lines = raw.filter(l => ledgerLineKey(headers, l) === rowKey(r))
      return lines.length === 1 ? introducedIn(eng, 'delivery.md', lines[0].trim()) : null
    }
    const sliceKey = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()
    for (const v of decisionWithdrawalRows(eng, rows)) {
      const vc = introducedIn(eng, 'decisions.md', v.withdrawalRaw)
      const at = vc ? rows.findIndex(r => !r.withdrawnByDecision && sliceKey(r.slice) === sliceKey(v.slice) && (String(r.date).match(/\d{4}-\d{2}-\d{2}/) || [''])[0] === v.date &&
        (c => c && c.hash !== vc.hash && gitIsAncestor(eng, vc.hash, c.hash))(commitOf(r))) : -1
      if (at === -1) rows.push(v)
      else rows.splice(at, 0, v)
    }
  }
  return { rows: reconcileValueRows(sortLedgerRowsByDate(rows), readClean(eng, 'success.md')), columnMissing: idx.accepted === -1 }
}
// A dated decision in which the signer (or the person who accepted the slice)
// withdraws acceptance of a named slice reads as a withdrawal row of that
// slice: "decision: Philippa Grisedale withdraws acceptance of Reorder alerts".
// The readers (close, status, defend) see it; the writers read the table only.
const WITHDRAW_DECISION_RE = /\b(?:withdraws?|withdrew|withdrawn|retracts?|retracted|revokes?|revoked|pulls?|pulled)\b[^.;\n]{0,40}\b(?:acceptance|approval|sign-?off)\b|\b(?:acceptance|approval|sign-?off)\b[^.;\n]{0,40}\b(?:withdrawn|retracted|revoked)\b/i
function decisionWithdrawals(eng, rows, lines = null) {
  const key = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()
  const slices = [...new Set(rows.map(r => key(r.slice)).filter(s => s.length >= 3))]
  if (!slices.length) return []
  const signer = signerNameKey(((readClean(eng, 'success.md').match(/^\*\*Stakeholder who signs off:\*\*[^\S\n]*(.*)$/m) || [])[1] || ''))
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const out = []
  for (const l of lines || readClean(eng, 'decisions.md').split('\n')) {
    const m = l.match(/^\s*[-*+]\s+\[(\d{4}-\d{2}-\d{2})\]\s*(.*)$/)
    if (!m) continue
    const text = m[2].replace(/\[@[^\]]*\]\s*/g, '')
    const plain = text.replace(/\[source:[^\]]*\]/gi, ' ')
    if (!WITHDRAW_DECISION_RE.test(plain) || /\b(?:not|never)\s+(?:been\s+)?(?:withdraw\w*|retract\w*|revok\w*)\b/i.test(plain)) continue
    const slice = slices.filter(s => new RegExp(`(?:^|[^\\w])${esc(s)}(?:$|[^\\w])`, 'i').test(plain)).sort((a, b) => b.length - a.length)[0]
    if (!slice) continue
    // By whom: the signer on record, or a person who accepted this slice.
    const people = [signer, ...rows.filter(r => key(r.slice) === slice).map(r => signerNameKey(require('./lib/value-ledger').acceptanceName(r.accepted).replace(/,?\s*\d{4}-\d{2}-\d{2}.*$/, '')))].filter(Boolean)
    // The withdrawing subject must be one of them, written right before the
    // withdraw verb ("Philippa Grisedale withdraws acceptance ..."). A name
    // elsewhere in the line or in a source tag is a mention, not the actor.
    const VERB = '(?:has\\s+|now\\s+|formally\\s+)?(?:withdraws?|withdrew|retracts?|retracted|revokes?|revoked|pulls?|pulled)\\b[^.;\\n]{0,40}\\b(?:acceptance|approval|sign-?off)\\b'
    const actor = people.some(p => [p, p.split(' ')[0]].some(n => new RegExp(`(?:^|[^\\w\\s]\\s*|\\b(?:and|but|so|then|that|today|now)\\s+)${esc(n)}\\s+${VERB}`, 'i').test(plain.trim())))
    if (!people.length || !actor) continue
    out.push({ date: m[1], slice, line: clipLine(text, 160), raw: l.trim() })
  }
  return out
}
function decisionWithdrawalRows(eng, rows) {
  const key = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()
  return decisionWithdrawals(eng, rows).map(w => {
    // The values that were current on the withdrawal date: a later measurement
    // is not what the customer withdrew.
    const own = sortLedgerRowsByDate(rows).filter(r => key(r.slice) === w.slice).reverse()
    const base = own.find(r => ((String(r.date || '').match(/\d{4}-\d{2}-\d{2}/) || [''])[0] || w.date) <= w.date) || own[0]
    const evidence = `decision ${w.date}`
    return {
      ...base, date: w.date, accepted: 'withdrawn', evidence, evidenceMissing: true, state: 'claimed', withdrawnByDecision: w.date, withdrawalRaw: w.raw,
      acceptanceStatus: base.acceptanceStatus === undefined ? undefined : 'withdrawn',
      cells: base.cells.map(([h, v]) => [h, /^date$/i.test(h) ? w.date : /accepted by/i.test(h) ? 'withdrawn' : /evidence/i.test(h) ? evidence : /^acceptance status$/i.test(h) ? 'withdrawn' : v]),
    }
  })
}
// Every reader takes the last row for a slice as its current state, so the
// rows go in row-date order: an older-dated row appended later (a replay of
// old notes, a backfill) is history and never supersedes a newer one. A row
// with no date keeps its place after the dated row above it of the same
// slice; it never takes the date of another slice. A tie keeps the ledger
// order.
const ledgerSliceKey = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()
function sortLedgerRowsByDate(rows) {
  const carry = new Map()
  return rows
    .map((r, i) => {
      const d = (String(r.date || '').match(/\d{4}-\d{2}-\d{2}/) || [''])[0]
      const slice = ledgerSliceKey(r.slice)
      if (d && isIsoDate(d)) carry.set(slice, d)
      return { r, i, k: carry.get(slice) || '' }
    })
    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : a.i - b.i))
    .map(x => x.r)
}

// perBucket (the close gate): close needs one customer acceptance per value
// bucket, as the close method says, not one on every measured row. A bucket
// with an accepted row does not block on its other measured rows.
function claimedValueRows(eng, { perBucket = false } = {}) {
  const { rows, columnMissing } = parseValueLedger(eng)
  // The ledger is append-only: the latest row for a slice is its current state
  // (as in the graph). An earlier measured row must not outlive its acceptance.
  const latest = new Map()
  for (const r of rows) {
    const key = String(r.slice || r.promised || '').replace(/\s+/g, ' ').trim().toLowerCase()
    if (!key) { latest.set(Symbol('row'), r); continue }
    latest.delete(key); latest.set(key, r)
  }
  // A row marked superseded (the term valueState already reads as "not
  // accepted") awaits no acceptance only when a later row for the same slice or
  // bucket replaced it. A superseded row with nothing after it is the current
  // measurement, and it still needs an acceptance.
  const bucketOf = r => String(r.bucket || '').trim().toLowerCase()
  const sliceOf = r => String(r.slice || r.promised || '').replace(/\s+/g, ' ').trim().toLowerCase()
  const replaced = r => {
    if (!/\bsuperseded\b/i.test(`${r.accepted} ${r.acceptanceStatus || ''}`)) return false
    const i = rows.indexOf(r)
    return rows.slice(i + 1).some(o => (sliceOf(r) && sliceOf(o) === sliceOf(r)) || (bucketOf(r) && bucketOf(o) === bucketOf(r)))
  }
  const current = [...latest.values()].filter(r => !replaced(r))
  let claimed = current.filter(r => r.state === 'claimed')
  if (perBucket) {
    const acceptedBuckets = new Set(current.filter(r => r.state === 'accepted' && bucketOf(r)).map(bucketOf))
    claimed = claimed.filter(r => !bucketOf(r) || !acceptedBuckets.has(bucketOf(r)))
  }
  // A row that names who accepted but cites no source: say so, not "nobody".
  const { acceptanceName } = require('./lib/value-ledger')
  const unsourced = claimed.map(r => acceptanceName(r.accepted) && r.evidenceMissing && String(r.accepted).replace(/\[[^\]]*\]/g, '').replace(/[,;]?\s*\d{4}-\d{2}-\d{2}\b/g, '').replace(/[\s,;]+$/, '').trim()).filter(Boolean)
  return { claimed: claimed.length, columnMissing, unsourcedNames: [...new Set(unsourced.map(n => clipLine(masking.mask(String(n)), 40)))], allNamed: claimed.length > 0 && unsourced.length === claimed.length }
}

// Value buckets in the ledger with no accepted row, judged on the latest row
// for each slice. A row with no bucket counts under its slice name.
function unacceptedValueBuckets(eng) {
  const { rows } = parseValueLedger(eng)
  if (!rows.length) return { noRows: true, buckets: [] }
  const latest = new Map()
  for (const r of rows) {
    const key = String(r.slice || r.promised || '').replace(/\s+/g, ' ').trim().toLowerCase()
    if (!key) { latest.set(Symbol('row'), r); continue }
    latest.delete(key); latest.set(key, r)
  }
  const groups = new Map()
  for (const r of latest.values()) {
    const name = String(r.bucket || '').trim() || String(r.slice || r.promised || 'value').trim()
    const k = name.toLowerCase()
    if (!groups.has(k)) groups.set(k, { name, accepted: false, named: false })
    if (r.state === 'accepted') groups.get(k).accepted = true
    if (require('./lib/value-ledger').acceptanceName(r.accepted) && r.evidenceMissing) groups.get(k).named = true
  }
  const open = [...groups.values()].filter(g => !g.accepted)
  return { noRows: false, buckets: open.map(g => clipLine(masking.mask(g.name), 40)), allNamed: open.length > 0 && open.every(g => g.named) }
}

function formatValueLedgerLine(r) {
  const name = r.slice || 'value'
  let body = r.promised || ''
  if (r.state !== 'unmeasured' && r.measured) {
    if (!body) body = r.measured
    else if (!body.includes(r.measured)) body = `${body} → ${r.measured}`
  }
  const head = body ? `${name}: ${body}` : name
  // A superseded row keeps its review flag: a withdrawal conflict still matters.
  if (r.superseded) return `${head} · superseded by a later row${r.acceptanceIssue ? `; ${r.acceptanceIssue}` : ''}`
  if (r.withdrawnByDecision) return `${head} \u00b7 withdrawn (decision ${r.withdrawnByDecision})`
  if (r.state === 'accepted') return `${head} · accepted by ${r.accepted}`
  const issue = r.acceptanceIssue ? `; ${r.acceptanceIssue}` : ''
  if (r.state === 'claimed') return `${head} · claimed, not yet accepted${issue}`
  return `${head} · not yet measured${issue}`
}

// The ledger is append-only: an earlier row for a slice that has a later row is
// history, not a current claim. Mark it so a reader does not chase it.
function markSupersededRows(rows) {
  const key = r => String(r.slice || '').replace(/\s+/g, ' ').trim().toLowerCase()
  const { acceptanceName } = require('./lib/value-ledger')
  return rows.map((r, i) => {
    const later = key(r) ? rows.slice(i + 1).filter(o => key(o) === key(r)) : []
    if (!later.length) return r
    // A conflict flag on history matters only for a row that claimed an
    // acceptance, and only until the slice is accepted again.
    const settled = later[later.length - 1].state === 'accepted' || !acceptanceName(r.accepted)
    const acceptanceIssue = settled && /^conflicting withdrawal/.test(r.acceptanceIssue || '') ? '' : r.acceptanceIssue
    return { ...r, superseded: true, acceptanceIssue }
  })
}

function valueLedgerStatusLines(eng, opts = {}) {
  const marked = markSupersededRows(parseValueLedger(eng).rows)
  // The current row for each slice first; superseded history after it, so a
  // short list never shows history in place of the current value.
  const rows = [...marked.filter(r => !r.superseded), ...marked.filter(r => r.superseded)]
  if (!rows.length) return ['    value: none yet']
  const cap = opts.compact ? 1 : 8
  const lines = rows.slice(0, cap).map(r => `    ${formatValueLedgerLine(r)}`)
  if (rows.length > cap) lines.push(`    … ${rows.length - cap} more in delivery.md`)
  return lines
}

// AI in scope for ship/close hygiene - the FDE's own words, wherever they wrote them.
// AI named as out of scope or a non-goal does not put AI in scope. A line is
// excluded when it carries that label ("Out of scope: AI chatbot"), sits under
// such a heading, or is a list item under a bare label line ("**Non-goals:**").
const EXCLUDED_SCOPE_RE = /^(?:[-*+]\s+|\d+[.)]\s+)?(?:\*\*|__)?\s*(?:explicitly\s+|proposed\s+)?(?:out[- ]of[- ]scope|not\s+in\s+scope|non[- ]?goals?|not\s+goals?|exclusions?|excluded)\b/i
function excludedScopeLine(lines, i) {
  if (EXCLUDED_SCOPE_RE.test(lines[i].trim().replace(/^#+\s*/, ''))) return true
  const item = /^\s*(?:[-*+]|\d+[.)])\s/
  // A bare label line ("**Explicitly out of scope:**") owns the list below it.
  if (item.test(lines[i])) {
    for (let j = i - 1; j >= 0; j--) {
      const t = lines[j].trim()
      if (!t || item.test(t)) continue
      if (EXCLUDED_SCOPE_RE.test(t) && /:\s*(?:\*\*|__)?\s*$/.test(t)) return true
      break
    }
  }
  // Everything under an out-of-scope or non-goals heading, to the next heading.
  for (let j = i - 1; j >= 0; j--) {
    const t = lines[j].trim()
    if (/^#{1,6}\s/.test(t)) return EXCLUDED_SCOPE_RE.test(t.replace(/^#+\s*/, ''))
  }
  return false
}

function withoutExcludedScope(md) {
  const lines = String(md || '').split('\n')
  return lines.filter((_, i) => !excludedScopeLine(lines, i)).join('\n')
}

const AI_SCOPE_HINT = "When AI is in scope, write 'AI in scope: yes' in success.md; when it is not, write 'AI in scope: no'."
const aiScopeLineRe = word => new RegExp(`^\\s*(?:[-*+]\\s+)?(?:\\*\\*|__)?AI in scope\\s*:?(?:\\*\\*|__)?\\s*:?\\s*(?:\\*\\*|__)?${word}\\b`, 'im')
const AI_SCOPE_LINE_RE = aiScopeLineRe('yes')
const AI_SCOPE_NO_RE = aiScopeLineRe('no')
// The explicit declaration in success.md: 'yes', 'no', or '' when there is
// none. A yes line and a no line together are unclear: the gate stays on.
function aiScopeDeclared(eng) {
  const success = stripTemplateNoise(readClean(eng, 'success.md'))
  const yes = AI_SCOPE_LINE_RE.test(success), no = AI_SCOPE_NO_RE.test(success)
  return yes ? 'yes' : no ? 'no' : ''
}
// The hint, unless success.md already says so; with the line that turned the
// heuristic on, so the engineer can see why the gate applies.
function aiScopeHint(eng) {
  if (aiScopeDeclared(eng) === 'yes') return ''
  const why = aiScopeReason(eng)
  if (!why || !why.line) return ` ${AI_SCOPE_HINT}`
  return ` AI scope inferred from ${why.file}: "${clipLine(masking.mask(why.line.replace(/[.\s]+$/, '')), 70)}" - if AI is not in scope, write 'AI in scope: no' in success.md.`
}
// Do not scan terrain.md: its template headers mention LLM and would false-positive every ship.
function engagementTouchesAI(eng) {
  return Boolean(aiScopeReason(eng))
}
// Why AI counts as in scope: { file, line } for the line that triggered it,
// or null. An explicit declaration in success.md decides: 'AI in scope: no'
// turns the heuristic off.
function aiScopeReason(eng) {
  const declared = aiScopeDeclared(eng)
  if (declared === 'yes') return { file: 'success.md', line: '' }
  if (declared === 'no') return null
  // The first line of a cleaned record that matches the test.
  const lineIn = (file, test) => {
    for (const l of stripLegendLines(withoutExcludedScope(stripTemplateNoise(readClean(eng, file)))).split('\n')) if (l.trim() && test(l)) return { file, line: l.trim().replace(/^[-*+]\s+/, '') }
    return null
  }
  const trust = readClean(eng, 'trust-profile.md')
  // The ## AI policy section that earn-trust writes is the FDE's own permission to use
  // AI tools (Status, Source, Next need). Those lines alone do not put AI in the product.
  const aiSecAll = stripTemplateNoise(sectionBody(trust, 'AI policy', { lastNonEmpty: true }) || '')
  const aiSec = aiSecAll.split('\n').filter(line => !/^\s*(?:status|source|next need)\s*:/i.test(line)).join('\n')
  if (aiSec.trim().length > 20) return { file: 'trust-profile.md', line: `## AI policy: ${aiSec.trim().split('\n').find(l => l.trim()) || ''}` }
  // A Status line that names a model in the product ("permitted-with-review -
  // a vision model reads label photos") puts AI in scope too.
  const policyHit = aiSecAll.split('\n').find(l => AI_PRODUCT_RE.test(l))
  if (policyHit) return { file: 'trust-profile.md', line: `## AI policy: ${policyHit.trim()}` }
  // An eval verdict (SHIP or NO-SHIP) means a model was evaluated for this work.
  if (latestEvalVerdict(eng)) return { file: 'evals.md', line: 'an eval verdict is on record' }
  // Not **AI code policy:** - that field is about the FDE's own agent writing
  // code ("permitted with human review"), which every engagement now has. AI in
  // the shipped product is a different claim, and only the record's own words
  // below can make it.
  // brief/success/risks included: an engagement is often declared AI in the brief
  // or in a risk ("nobody can say what the accuracy was") and never again.
  const blob = stripTemplateNoise([
    readClean(eng, 'delivery.md'),
    readClean(eng, 'decisions.md'),
    readClean(eng, 'brief.md'),
    readClean(eng, 'success.md'),
    readClean(eng, 'risks.md'),
    readClean(eng, 'assumptions.md'),
  ].map(md => withoutExcludedScope(stripTemplateNoise(md))).join('\n'))
  // No bare "prompt": "prompt response" / "prompt payment" is ordinary delivery
  // English and would fail every non-AI ship on a missing eval receipt.
  // "an AI triage assistant", "the AI drafts replies": AI as the thing being
  // built, in capitals. Case-sensitive, so "said" or "aim" never match, and
  // legend lines are dropped, so template guidance ("unless AI touches") does not.
  const AI_WORD_RE = /\b(?:an?|the|our|their|this|new)\s+AI\b|\bAI[- ](?:assistant|agent|model|feature|workflow|classifier|chatbot|copilot|triage|pilot|system|service|powered|generated|drafted|drafts|output|answers?|replies)\b/
  const AI_TERM_RE = /\bAI in scope\b|\b(llm|rag|embedding|model card|model output|model drift|agentic|openai|anthropic|vector database|vector db|fine-tun\w*|hallucinat\w*)\b|\bmodel inference\b|\binference (?:api|endpoint|server|engine)\b|\b(?:system|model|user)\s+prompts?\b|\bprompt (?:engineering|injection|template)/i
  const files = ['delivery.md', 'decisions.md', 'brief.md', 'success.md', 'risks.md', 'assumptions.md']
  const at = test => files.map(file => lineIn(file, test)).find(Boolean)
  if (AI_WORD_RE.test(stripLegendLines(blob))) return at(l => AI_WORD_RE.test(l)) || { file: 'the record', line: '' }
  if (AI_TERM_RE.test(blob)) return at(l => AI_TERM_RE.test(l)) || { file: 'the record', line: '' }
  if (AI_PRODUCT_RE.test(blob)) return at(l => AI_PRODUCT_RE.test(l)) || { file: 'the record', line: '' }
  return null
}
// The common ways a record names a model in the product: a vision, speech,
// language or ML model; OCR; a classifier; an LLM; embeddings; "the model
// reads / scores / predicts ..."; an LLM or AI agent. A data, pricing,
// operating or business model is not AI.
const NOT_AI_MODEL = '(?<!\\b(?:data|pricing|operating|business|cost|financial|threat|domain|delivery|engagement|staffing|revenue|service|support|charging|subscription|commercial|governance|maturity|mental|role|security|access|object|process|semantic|logical|physical|relational|entity)[\\s-])'
const AI_PRODUCT_RE = new RegExp([
  '\\b(?:vision|speech|voice|image|language|ml|machine[- ]learning|computer[- ]vision|classification|scoring|prediction|predictive|generative|foundation|transcription|ocr|nlp|detection|recognition)\\s+models?\\b',
  '\\bocr\\b', '\\bspeech[- ]to[- ]text\\b', '\\bclassifiers?\\b', '\\bllms?\\b', '\\bembeddings?\\b',
  `${NOT_AI_MODEL}\\bmodels?\\s+(?:reads|scores|predicts|classifies|extracts|drafts|suggests|ranks|flags|detects|transcribes|labels|tags|routes|answers|summari[sz]es|recognises|recognizes|generates)\\b`,
  '\\b(?:llm|ai|autonomous|coding|agentic)\\s+agents?\\b', '\\bagentic\\b',
].join('|'), 'i')

// The repo says AI even when the record does not. Read-only, capped, local: the
// point is to refuse to run a silent green ship over an unevaluated model.
function workspaceAIHit(eng) {
  const slug = path.basename(path.dirname(eng))
  const ws = readRegistry().filter(r => r.slug === slug).map(r => r.workspace)
  for (const dir of ws.slice(0, 3)) {
    let files
    try {
      if (!fs.existsSync(dir)) continue
      files = walk(dir, CODE_EXT, 1500)
    } catch (_) { continue }
    const hit = grepFiles(files, AI_CODE_RE, 1)[0]
    if (hit) return { workspace: dir, file: hit.file }
  }
  return null
}

// The latest **Verdict:** in evals.md (SHIP | NO-SHIP, per the template), or ''.
// Every verdict line in evals.md with its value, run date and receipt block.
// value: SHIP, NO-SHIP ("NO SHIP", "NOSHIP", "DO NOT SHIP" too) or OTHER for
// any other word. The run date is the date in the nearest heading above.
function evalVerdicts(eng) {
  // Both sources are read together: a newer NO-SHIP in the Eval or Ship
  // receipts sections of delivery.md blocks a SHIP in evals.md, and the other
  // way round. delivery.md verdicts pass only on the same standard lines.
  // In delivery.md every verdict line counts, in an eval or ship receipt
  // section or in a delivery log row; prose such as "do not ship" counts only
  // in an eval or ship receipt section. No legend line is dropped here.
  const own = evalVerdictsIn(stripTemplateNoise(readClean(eng, 'evals.md')), 'evals.md', () => true)
  const del = evalVerdictsIn(stripTemplateNoise(readClean(eng, 'delivery.md')), 'delivery.md', h => /\beval\b|\bship receipts?\b/i.test(h))
  const out = [...own, ...del].map((v, i) => ({ ...v, order: i }))
  out.criticals = [...own.criticals, ...del.criticals]
  return out
}
// A date in the forms receipts use: 2026-12-12, 2026/12/12, Dec 12, 2026,
// 12 Dec 2026. Returns YYYY-MM-DD, or '' when none parses.
const MONTH_NUM = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
function parseAnyDate(text) {
  const t = String(text || '')
  const iso = (y, m, d) => {
    const out = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    return isIsoDate(out) ? out : ''
  }
  const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?'
  let m = t.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/)
  if (m) return iso(m[1], m[2], m[3])
  m = t.match(new RegExp(`\\b${MON}\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`, 'i'))
  if (m) return iso(m[3], MONTH_NUM[m[1].toLowerCase()], m[2])
  m = t.match(new RegExp(`\\b(\\d{1,2})\\s+${MON},?\\s+(\\d{4})\\b`, 'i'))
  if (m) return iso(m[3], MONTH_NUM[m[2].toLowerCase()], m[1])
  return ''
}
const ANY_DATE_RE = /\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4}\b|\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+\d{4}\b/gi

// One tokenizer for every eval record. A line, or each cell of a table row,
// goes through the same two matchers: a verdict label and a critical-fail
// label, each followed by a colon, an equals sign or a dash. A label may carry
// a note: "Critical fails (must be 0): 2". "| Verdict | NO-SHIP |", a Verdict
// or Critical fails column, and "| Verdict - NO-SHIP |" all read the same.
//
// The date of an entry is its own date first: a date that opens the line or
// its log-entry prefix ("- [2026-12-15] ..."), a run date in the prefix ("Run
// 2026-12-15: Verdict ..."), a date right after the value ("NO-SHIP on
// 2026-12-15"), or a date cell in a table row. Only then the nearest heading
// date. A date inside explanatory text never counts.
const NO_SHIP_TOKEN_RE = /\bNO[\s-]?SHIP\b/
const SHIP_LEGEND_RE = /\bSHIP\s*[|/]\s*NO[\s-]?SHIP\b|\bNO[\s-]?SHIP\s*[|/]\s*SHIP\b/i
// A log entry is dated or "[undated]" (debrief and ingest never invent a date).
// An undated entry is still an event: it has no date and never borrows one.
const LOG_ENTRY_RE = /^\s*[-*+]\s+\[(?:\d{4}-\d{2}-\d{2}|undated)\]/
const DO_NOT_SHIP_RE = /\b(?:do\s+not|don'?t|must\s+not|should\s+not|cannot|can'?t)\s+ship\b/i
const EVAL_WRITER_RE = /\(fde log eval, run (\d+)\)/i
const EVAL_LABEL_SEP = '\\s*(?:\\([^)]*\\)\\s*)?(?:[:=]|[-\\u2013\\u2014](?=\\s))\\s*'
const VERDICT_LABEL_RE = new RegExp(`(?:^|[\\s(|])verdict${EVAL_LABEL_SEP}(.*)$`, 'i')
const CRITICAL_LABEL_RE = new RegExp(`(?:^|[\\s(|])critical fails?${EVAL_LABEL_SEP}(.*)$`, 'i')
const DATE_SRC = ANY_DATE_RE.source
const LEADING_DATE_RE = new RegExp(`^(?:(?:[-*+]|\\d+[.)])\\s+)?[\\s[(*_]*(${DATE_SRC})`, 'i')
const PREFIX_RUN_DATE_RE = new RegExp(`\\b(?:run|rerun|re-run|eval|evaluated|dated|on)\\s*:?\\s*(${DATE_SRC})\\s*[\\])]?[\\s,;:.\\-\\u2013\\u2014]*$`, 'i')
const VALUE_DATE_RE = new RegExp(`^\\s*[,;(\\-\\u2013\\u2014]?\\s*(?:on\\s+|dated\\s+|run\\s+)?(${DATE_SRC})\\s*\\)?\\s*\\.?\\s*$`, 'i')
const plainEvalText = s => String(s || '').replace(/\*\*|__|`/g, '').trim()

// The critical-fail count, for the gate and the receipt reader alike.
// Returns null when the text has no label; else { n, strict, empty, prefix }.
// strict: the value is a whole number alone (a trailing note is allowed).
function parseCriticalCount(text) {
  const t = plainEvalText(text)
  const m = t.match(CRITICAL_LABEL_RE)
  if (!m) return null
  const value = m[1].trim()
  const strict = value.match(/^(\d+)\s*(?:\([^)]*\))?\s*\.?$/)
  const first = (value.match(/^[\w]+/) || [''])[0]
  return { n: strict ? Number(strict[1]) : (first ? readCount(first) : null), strict: Boolean(strict), empty: !value, prefix: t.slice(0, m.index), value }
}

// The segments of one line: the line itself, or one per table cell.
function evalSegments(line, nextLine, table) {
  const t = line.trim()
  if (!/^\|/.test(t)) return { segments: [t], rowDate: '', table: null }
  if (isTableSep(t)) return { segments: [], rowDate: '', table, skip: true }
  const cells = t.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => plainEvalText(c))
  if (/^\|/.test((nextLine || '').trim()) && isTableSep((nextLine || '').trim())) {
    const col = rx => cells.findIndex(c => rx.test(c))
    return { segments: [], rowDate: '', table: { verdict: col(/^verdict$/i), critical: col(/^critical fails?(?:\s*\([^)]*\))?$/i), date: col(/^date$/i) }, skip: true }
  }
  const segments = []
  let rowDate = ''
  cells.forEach((c, j) => {
    if (table && j === table.verdict) { if (c) segments.push(`Verdict: ${c}`); return }
    if (table && j === table.critical) { if (c) segments.push(`Critical fails: ${c}`); return }
    if (!rowDate && c && parseAnyDate(c) && !c.replace(ANY_DATE_RE, '').replace(/[\s[\]()]/g, '')) rowDate = parseAnyDate(c)
    const label = c.match(/^(verdict|critical fails?)(?:\s*\([^)]*\))?\s*:?$/i)
    if (label) {
      const value = cells.slice(j + 1).find(Boolean) || ''
      segments.push(`${label[1]}: ${value}`)
      return
    }
    if (!(cells[j - 1] || '').match(/^(verdict|critical fails?)(?:\s*\([^)]*\))?\s*:?$/i)) segments.push(c)
  })
  return { segments, rowDate, table }
}

// The entry's own date: see the comment at the top.
function entryOwnDate(prefix, after, rowDate) {
  if (rowDate) return rowDate
  const lead = prefix.match(LEADING_DATE_RE)
  if (lead) return parseAnyDate(lead[1])
  const run = prefix.match(PREFIX_RUN_DATE_RE)
  if (run) return parseAnyDate(run[1])
  const tail = String(after || '').match(VALUE_DATE_RE)
  return tail ? parseAnyDate(tail[1]) : ''
}

function classifyVerdict(raw) {
  const bare = raw.replace(ANY_DATE_RE, ' ').replace(/[()[\]]/g, ' ').replace(/\s+[-\u2013\u2014,;:]+\s*$|^\s*[-\u2013\u2014,;:]+\s+/g, ' ').replace(/[\s.!,;:\-\u2013\u2014]+$/g, '').replace(/^on\s*$|\s+on$/i, '').trim()
  return /^(?:no[\s-]*ship|do\s+not\s+ship|don'?t\s+ship)\b/i.test(raw) ? 'NO-SHIP' : /^ship$/i.test(bare) ? 'SHIP' : 'OTHER'
}

// prose(heading) says whether "do not ship" prose counts under that heading.
// "Critical fails: N" entries are returned too, as out.criticals.
function evalVerdictsIn(e, where, prose = () => false) {
  const lines = e.split('\n')
  const out = []
  const criticals = []
  let pos = 0, heading = null, table = null
  const found = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const t = line.trim()
    if (/^#{1,6}\s/.test(t)) {
      const w = t.match(EVAL_WRITER_RE)
      heading = { at: pos, date: parseAnyDate(t), text: t, writerRun: w ? Number(w[1]) : 0 }
    }
    const seg = evalSegments(line, lines[i + 1], /^\|/.test(t) ? table : null)
    table = seg.table
    const shown = clipLine(masking.mask(t.replace(/^[-*+]\s+/, '')), 70)
    // An "[undated]" log entry does not take the heading date.
    const headDate = heading && !UNDATED_ENTRY_RE.test(t) ? heading.date : ''
    let any = false
    for (const s of seg.segments) {
      const c = parseCriticalCount(s)
      if (c && !c.empty && (c.n === null || c.n > 0)) {
        any = true
        const own = entryOwnDate(c.prefix, c.value.replace(/^\w+/, ''), seg.rowDate)
        criticals.push({ at: pos, n: c.n, line: shown, own: Boolean(own), date: own || headDate, where })
      }
      const plain = plainEvalText(s)
      const m = plain.match(VERDICT_LABEL_RE)
      if (!m) {
        // A NO-SHIP token with no Verdict label ("Eval receipt: NO-SHIP", a
        // receipts cell "evals.md 2026-12-10 NO-SHIP") is a NO-SHIP verdict in
        // an eval or ship receipt section, or in a dated delivery log entry.
        // The "SHIP | NO-SHIP" legend form names both and is not a verdict.
        const tok = plain.match(NO_SHIP_TOKEN_RE)
        if (tok && !SHIP_LEGEND_RE.test(plain) && (prose(heading ? heading.text : '') || LOG_ENTRY_RE.test(t))) {
          any = true
          found.push({
            at: pos, value: 'NO-SHIP', prose: true, word: tok[0], line: shown, conditional: false,
            date: entryOwnDate(plain.slice(0, tok.index), plain.slice(tok.index + tok[0].length), seg.rowDate) || headDate,
            heading,
          })
        }
        continue
      }
      const raw = m[1].trim()
      if (!raw) continue
      any = true
      const value = classifyVerdict(raw)
      const head = raw.match(/^(?:no[\s-]*ship|do\s+not\s+ship|don'?t\s+ship|ship)\b/i)
      found.push({
        at: pos, value, prose: false,
        word: clipLine(masking.mask(raw.split(/\s+/).slice(0, 5).join(' ')), 40),
        line: shown,
        conditional: value === 'OTHER' && /^ship\b/i.test(raw),
        date: entryOwnDate(plain.slice(0, m.index), head ? raw.slice(head[0].length) : '', seg.rowDate) || headDate,
        heading,
      })
    }
    if (!any && !/^\|/.test(t) && DO_NOT_SHIP_RE.test(t) && prose(heading ? heading.text : '')) {
      const said = (t.match(DO_NOT_SHIP_RE) || [''])[0]
      found.push({ at: pos, value: 'NO-SHIP', prose: true, word: said, line: shown, conditional: false, date: entryOwnDate(t, '', '') || headDate, heading })
    }
    pos += line.length + 1
  }
  const headAt = [...e.matchAll(/^#{1,6}\s.*$/gm)].map(h => h.index)
  // Prose lines are verdicts, but not block bounds: a receipt keeps its lines.
  const bounds = found.filter(v => !v.prose)
  for (let i = 0; i < found.length; i++) {
    const v = found[i], b = bounds.indexOf(v)
    const prev = b > 0 ? bounds[b - 1] : null, next = b !== -1 ? bounds[b + 1] : null
    // The block runs from the heading above (or the verdict line when an
    // earlier verdict shares the section) to the next heading or verdict.
    const sectionStart = v.heading ? v.heading.at : 0
    const start = prev && prev.at >= sectionStart ? v.at : sectionStart
    const nextHead = headAt.find(h => h > v.at)
    const end = Math.min(nextHead === undefined ? e.length : nextHead, next && next.at > v.at ? next.at : e.length)
    out.push({ value: v.value, word: v.word, line: v.line, conditional: v.conditional, date: v.date, order: i, block: e.slice(start, end), start, end, writerRun: v.heading ? v.heading.writerRun : 0, where })
  }
  out.criticals = criticals
  return out
}
// The verdict that decides, and every reason it cannot pass. The latest is by
// run date when every verdict has one, else the last in the file. A SHIP
// passes only when every other verdict that is not SHIP is provably older:
// both dates parse and its date is earlier. A run dated in the future refuses.
function evalVerdictState(eng) {
  const all = evalVerdicts(eng)
  if (!all.length) return null
  const latest = all.every(v => v.date) ? all.reduce((best, v) => (v.date >= best.date ? v : best)) : all[all.length - 1]
  const today = new Date().toISOString().slice(0, 10)
  const problems = []
  for (const v of all) if (v.date && v.date > today) problems.push({ kind: 'future', v })
  // Same day: a later run block from fde log eval wins over an earlier one;
  // the writer records the run number in its heading.
  const older = (v, than) => Boolean(v.date && than.date && (v.date < than.date ||
    (v.date === than.date && than.writerRun && than.order > v.order && than.where === v.where)))
  if (latest.value === 'SHIP') {
    for (const v of all) {
      if (v === latest || v.value === 'SHIP') continue
      if (!older(v, latest)) problems.push({ kind: 'newer', v })
    }
    // "Critical fails: N" above 0 blocks in any eval block not provably older,
    // whatever its verdict says. The SHIP's own receipt is checked below.
    // An undated line inside the SHIP's own block is that receipt's count; a
    // line with its own date is a separate entry and is judged by that date.
    for (const c of all.criticals || []) {
      if (!c.own && c.where === latest.where && c.at >= latest.start && c.at < latest.end) continue
      if (!(c.date && latest.date && (c.date < latest.date || (c.date === latest.date && latest.writerRun && c.where === latest.where && c.at < latest.start)))) problems.push({ kind: 'critical', v: c })
    }
  }
  return { latest, all, problems }
}
function latestEvalVerdictEntry(eng) {
  const state = evalVerdictState(eng)
  return state ? state.latest : null
}
function latestEvalVerdict(eng) {
  const v = latestEvalVerdictEntry(eng)
  return v ? v.value : ''
}

// The receipt fields of the latest verdict in evals.md (eval-pack.md, step 6):
// "**Critical fails (must be 0):** N" and "**Golden:** P/T pass (threshold: X)".
// A SHIP verdict with critical fails above 0, or a score under the stated
// threshold, is not a pass.
function evalReceiptBlockers(eng) {
  const v = latestEvalVerdictEntry(eng)
  if (!v || v.value !== 'SHIP') return []
  // Under SHIP, only the two standard lines in the latest verdict block can
  // pass; free-text detection adds blockers and never passes a receipt.
  const receipt = v.block
  return [...new Set([...standardReceiptBlockers(receipt), ...receiptFieldBlockers(receipt)])]
}

// eval-pack.md receipt lines, bold allowed:
//   Critical fails: <integer>
//   Golden: <passed>/<total> (threshold: <X>)   X = 90% | 18/20 | 0.9 | 18
// Ship passes only when both parse, critical fails is 0 and passed/total meets X.
// A missing or unparsable line is 'nonstandard'.
function standardReceiptBlockers(receipt) {
  const out = []
  const crit = [], golden = [], extra = []
  let bad = false
  for (const raw of String(receipt || '').split('\n')) {
    const t = raw.replace(/\*\*|__|`/g, '').trim().replace(/^(?:[-*+]|\d+[.)])\s+/, '')
    // The same parser the gate uses. A note is allowed on the label or after
    // the number: "Critical fails (must be 0): 0", "Critical fails: 0 (must be 0)".
    const c = parseCriticalCount(t)
    if (c && !c.prefix.trim()) {
      if (c.strict) crit.push({ n: c.n, line: t }); else bad = true
      continue
    }
    if (/^golden\s*:/i.test(t)) {
      const m = t.match(/^golden\s*:\s*(\d+)\s*\/\s*(\d+)(?:\s+pass(?:ed)?)?\s*\(\s*threshold\s*:\s*(\d+(?:\.\d+)?)\s*(%|\/\s*\d+)?\s*\)\s*$/i)
      if (!m) { bad = true; continue }
      const passed = Number(m[1]), total = Number(m[2]), v = Number(m[3]), unit = (m[4] || '').replace(/\s/g, '')
      let need = null
      if (unit === '%') need = v / 100
      else if (unit.startsWith('/')) need = Number(unit.slice(1)) > 0 ? v / Number(unit.slice(1)) : null
      else if (v <= 1 && /\./.test(m[3])) need = v
      else if (Number.isInteger(v) && v <= total) need = v / total
      if (!total || passed > total || need === null || need > 1) { bad = true; continue }
      golden.push({ ratio: passed / total, need, total, shown: `${passed}/${total}`, bar: `${m[3]}${unit}`, line: t })
      continue
    }
    // Any other stated bar in the block: "threshold agreed with sponsor: 90%",
    // "target (sponsor): 18/20". Only a rate bar counts; the highest one wins.
    for (const b of t.matchAll(/\b(?:threshold|target|bar|minimum|min|required|requirement|pass mark)\b[^:=\n]{0,40}[:=]\s*(\d+(?:\.\d+)?)\s*(%|\/\s*\d+)?/gi)) {
      const v = Number(b[1]), unit = (b[2] || '').replace(/\s/g, '')
      if (unit === '%') extra.push({ need: () => v / 100, bar: `${b[1]}%` })
      else if (unit.startsWith('/') && Number(unit.slice(1)) > 0) extra.push({ need: () => v / Number(unit.slice(1)), bar: `${b[1]}${unit}` })
      else if (!unit && v <= 1 && /\./.test(b[1])) extra.push({ need: () => v, bar: b[1] })
    }
  }
  for (const g of golden) for (const x of extra) if (x.need(g.total) > g.need) { g.need = x.need(g.total); g.bar = x.bar }
  if (bad || !crit.length || !golden.length) out.push('nonstandard')
  const top = crit.reduce((a, c) => (!a || c.n > a.n ? c : a), null)
  if (top && top.n > 0) out.push(`${top.n} critical fail(s) ("${clipLine(masking.mask(top.line), 80)}")`)
  // Quote the receipt line, so the refusal names the line to fix.
  for (const g of golden) if (g.ratio < g.need) out.push(`a score of ${g.shown} below the stated threshold (${g.bar}) ("${clipLine(masking.mask(g.line), 80)}")`)
  return out
}

// Number words a receipt may use for a small count.
const COUNT_WORDS = { zero: 0, none: 0, no: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 }
function readCount(token) {
  const t = String(token || '').trim().toLowerCase().replace(/[.,;)]+$/, '')
  if (/^\d+$/.test(t)) return Number(t)
  return Object.prototype.hasOwnProperty.call(COUNT_WORDS, t) ? COUNT_WORDS[t] : null
}

// Critical fails and score/threshold pairs, in the wordings receipts use:
// "Critical fails: 1", "Critical failures - 2", "2 critical fails (G1, G7)",
// "| Critical fails | 2 |", "Critical fails (must be 0): two",
// "Golden: 15/20 pass (threshold: 90%)", "Score: 88% (threshold 90%)".
// A critical-fail label whose count cannot be read is 'unreadable'.
function receiptFieldBlockers(receipt) {
  const out = []
  const LABEL = /critical[- ]?fail(?:s|ures?)?\b/i
  const lines = String(receipt || '').split('\n')
  // Every count read in the receipt is kept: any count above 0 blocks, so a
  // later "No critical fails in the held-out set" cannot hide an earlier 2.
  const counts = []
  // The line each count came from, so the refusal can quote it.
  const countLines = []
  const quoteOf = i => lines[i].replace(/\*\*|__|`/g, '').trim().replace(/^(?:[-*+]|\d+[.)])\s+/, '')
  let unreadable = false
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].replace(/\*\*|__/g, '').trim()
    if (!LABEL.test(t)) continue
    if (t.startsWith('|')) {
      // A table header row (the next line is the |---| rule) names columns only.
      if (/^\|[\s:|]*-[\s:|-]*$/.test((lines[i + 1] || '').trim())) continue
      const cells = t.replace(/^\||\|$/g, '').split('|').map(c => c.trim())
      const at = cells.findIndex(c => LABEL.test(c))
      const n = readCount((cells.slice(at + 1).find(Boolean) || '').split(/\s+/)[0])
      if (n === null) unreadable = true; else { counts.push(n); countLines.push(quoteOf(i)) }
      continue
    }
    const body = t.replace(/^(?:[-*+]|\d+[.)])\s+/, '')
    // A number right before the label, anywhere in the line: "Run 3 had 2 critical failures".
    const before = [...body.matchAll(/\b(\w+)\s+critical[- ]?fail/gi)].map(m => readCount(m[1])).filter(n => n !== null)
    if (before.length) { counts.push(...before); before.forEach(() => countLines.push(quoteOf(i))); continue }
    const label = body.match(/^critical[- ]?fail(?:s|ures?)?\b/i)
    if (!label) continue
    // Parentheticals and up to four qualifier words may sit between the label
    // and the separator: "Critical fails (must be 0): two", "Critical fails this run: 2".
    const rest = body.slice(label[0].length).replace(/\([^)]*\)/g, ' ')
    const sep = rest.match(/^\s*((?:[A-Za-z'][A-Za-z'-]*\s*){0,4}?)([:=\-\u2013\u2014]+)\s*(\S*)/)
    if (sep) {
      const n = readCount(sep[3])
      if (n !== null) { counts.push(n); countLines.push(quoteOf(i)) } else unreadable = true
      continue
    }
    const direct = readCount((rest.match(/^\s*(\S+)/) || [])[1])
    if (direct !== null) { counts.push(direct); countLines.push(quoteOf(i)) }
  }
  // Any count above 0 blocks; any label without a readable count blocks too,
  // even when another label reads 0 (a held-out zero says nothing about the rest).
  const worst = counts.length ? Math.max(...counts) : null
  if (worst !== null && worst > 0) out.push(`${worst} critical fail(s) ("${clipLine(masking.mask(countLines[counts.indexOf(worst)]), 80)}")`)
  if (unreadable) out.push('unreadable')
  // Every stated bar counts: "(target: 85%, threshold: 90%)" needs 90%. A bar
  // on its own line ("Threshold: 90%") applies to each score line.
  const BAR = '(?:threshold|target|required|requirement|minimum|min|bar)'
  const barRes = [
    new RegExp(`\\b${BAR}\\b\\s*(?:of|is|at)?\\s*[:=]?\\s*(\\d+(?:\\.\\d+)?)\\s*(%|\\/\\s*\\d+)?`, 'gi'),
    /\b(?:against|vs\.?|versus)\s+(?:a|an|the)?\s*(\d+(?:\.\d+)?)\s*(%|\/\s*\d+)?/gi,
  ]
  const barsOf = t => barRes.flatMap(rx => [...t.matchAll(rx)]).map(m => ({ index: m.index, v: Number(m[1]), unit: (m[2] || '').replace(/\s/g, ''), shown: `${m[1]}${(m[2] || '').replace(/\s/g, '')}` }))
  const scoreOf = head => {
    const frac = head.match(/(\d+)\s*\/\s*(\d+)/)
    const pct = head.match(/(\d+(?:\.\d+)?)\s*%/)
    if (frac && Number(frac[2]) > 0) return { ratio: Number(frac[1]) / Number(frac[2]), total: Number(frac[2]), shown: `${frac[1]}/${frac[2]}` }
    if (pct) return { ratio: Number(pct[1]) / 100, total: null, shown: `${pct[1]}%` }
    return null
  }
  const needOf = (b, total) => b.unit === '%' ? b.v / 100
    : b.unit.startsWith('/') ? b.v / Number(b.unit.slice(1) || 1)
      : b.v <= 1 ? b.v
        : total && b.v <= total ? b.v / total
          : b.v / 100
  const texts = lines.map(line => line.replace(/\*\*|__/g, ''))
  // Standalone bars: a bar line with no score in front of its first bar.
  const standalone = texts.flatMap(t => {
    const bars = barsOf(t)
    if (!bars.length) return []
    const first = Math.min(...bars.map(b => b.index))
    // Only a rate bar (90%, 18/20, 0.9) applies across lines; "target 300ms" does not.
    return scoreOf(t.slice(0, first)) ? [] : bars.filter(b => b.unit || b.v <= 1)
  })
  for (const t of texts) {
    const own = barsOf(t)
    let score
    if (own.length) score = scoreOf(t.slice(0, Math.min(...own.map(b => b.index))))
    else if (standalone.length && /\b(?:score|pass(?:\s*rate)?|passed|accuracy|golden|precision|recall|f1)\b/i.test(t)) score = scoreOf(t)
    if (!score) continue
    const bars = own.length ? [...own, ...standalone] : standalone
    let top = null
    for (const b of bars) {
      const need = needOf(b, score.total)
      if (!top || need > top.need) top = { need, shown: b.shown }
    }
    if (top && score.ratio < top.need) out.push(`a score of ${score.shown} below the stated threshold (${top.shown}) ("${clipLine(masking.mask(t.trim().replace(/^(?:[-*+]|\d+[.)])\s+/, '').replace(/`/g, '')), 80)}")`)
  }
  return out
}

// Fail closed: only a SHIP verdict counts, in evals.md or else in the Eval or
// Ship receipts sections of delivery.md; its standard lines are checked by
// evalReceiptBlockers. Golden rows, run dates or a "pass" word alone are not a receipt.
function hasEvalReceipt(eng) {
  const state = evalVerdictState(eng)
  return Boolean(state && state.latest.value === 'SHIP' && !state.problems.length)
}

// Lean line for session-start TRIAGE - count + top issue + NL cue. Omitted when clean.
function hygieneTriageLines(eng) {
  const issues = collectDoctorIssues(eng)
  if (!issues.length) return []
  const top = clipLine(maskDisplay(issues[0].replace(/\s+/g, ' ').trim()), 72)
  return [
    `  hygiene: ${issues.length} issue(s) - ${top}${issues[0].length > 72 ? '…' : ''}`,
    '    → say "@fde clean up the fieldbook" when ready (agent runs fde doctor; nothing auto-rewrites), or: fde doctor',
  ]
}

function deliverySummaryFor(eng) {
  const signals = computeSignals(eng)
  const next = stripTemplateNoise(sectionBody(readClean(eng, 'context.md'), 'Next action', { lastNonEmpty: true })).trim()
  const signer = ((readClean(eng, 'success.md').match(/^\*\*Stakeholder who signs off:\*\*[^\S\n]*(.*)$/m) || [])[1] || '').trim()
  const high = extractRisks(eng).filter(r => r.severity === 'high')
  return deliverySummary({ signals, next, hasNext: !!next,
    hasSigner: !!require('./lib/value-ledger').acceptanceName(signer),
    highRisks: high.length, topRisk: (high.find(r => !/\(private - redacted\)/.test(r.text)) || {}).text || '',
    valueRows: parseValueLedger(eng).rows,
    quiet: signals.ageDays !== Infinity && signals.ageDays >= 3,
  })
}

function firstActionLine(eng) {
  const action = deliverySummaryFor(eng).firstAction
  return `  do first: ${previewLine(action.text, 140)} (${action.source}: ${previewLine(action.reason, 140)})`
}

function printTriageBlock(eng) {
  console.log(resumeTriage(eng))
  console.log(firstActionLine(eng))
  for (const line of agingRiskLines(eng)) console.log(line)
  for (const line of hygieneTriageLines(eng)) console.log(line)
}

// Open risks dated 14+ days ago and never retired: escalation candidates.
// Omitted when none. readClean, so a <private> risk never reaches the session.
function agingRiskLines(eng) {
  const aging = riskAge.agingRisks(readClean(eng, 'risks.md'))
  if (!aging.length) return []
  const top = aging[0]
  const who = top.owner ? ` [owner: ${masking.mask(top.owner)}]` : ' [owner not set]'
  return [
    `  aging: ${aging.length} open risk(s) ${riskAge.AGING_DAYS}+ days old - oldest ${top.ageDays}d${who}: ${clipLine(maskDisplay(top.text), 80)}`,
    '    → escalate it to its owner (or the sponsor if none), or retire it: fde log risk --retire "<text>" --reason "<why>"',
  ]
}

// What a session must not have to ask for: who signs, what was promised, what was
// decided. Read-only, and from the same places the writers use - the signer is
// success.md **Stakeholder who signs off** (what `signer:` fills), never a role
// guess out of stakeholders.md, where contacts live. Bounded on purpose (<= 6
// lines): this is injected into every session.
function recordDigest(eng) {
  const success = stripTemplateNoise(readClean(eng, 'success.md'))
  const signer = ((success.match(/^\*\*Stakeholder who signs off:\*\*[^\S\n]*(.*)$/m) || [])[1] || '').trim()
  // "(none)" rather than a missing line: on session start, nobody named to sign
  // off is the fact worth seeing, not an absence to scroll past.
  const lines = [`  signer: ${clipLine(masking.mask(signer), 110) || '(none)'}`]
  const { rows } = parseValueLedger(eng)
  const promisedRow = [...rows].reverse().find(r => r.promised)
  if (promisedRow) {
    lines.push(`  promised: ${clipLine(masking.mask(formatValueLedgerLine(promisedRow)), 110)}`)
  } else {
    const target = ((success.match(/^\*\*Baseline[^\S\n]*→[^\S\n]*target:\*\*[^\S\n]*(.*)$/m) || [])[1] || '').trim()
    if (target) lines.push(`  promised: ${clipLine(masking.mask(target), 110)}`)
  }
  const decisions = datedDecisions(readClean(eng, 'decisions.md')).slice(-2)
  for (const d of decisions) lines.push(`  decided: ${formatDecisionRecord(d.text)}; source: ${previewLine(sourceReference(d.text) || '(missing)', 100)}`)
  // "[undated]" decisions show after the dated ones, marked: never as the latest.
  for (const l of readClean(eng, 'decisions.md').split('\n').filter(l => UNDATED_ENTRY_RE.test(l)).slice(-2)) {
    lines.push(`  decided (undated): ${formatDecisionRecord(l)}; source: ${previewLine(sourceReference(l) || '(missing)', 100)}`)
  }
  return ['RECORD (read-only - success, delivery, decisions)', ...lines]
}

// ---------- graph (derived, read-only view over the record) ----------
// Every table inside one section, keyed by its header row. The domain map
// holds three tables under one heading; parseMdTable stops at the first.
function tablesInSection(md, heading) {
  const body = stripTemplateNoise(sectionBody(md, heading, { lastNonEmpty: true }))
  const tables = []
  let block = []
  const flush = () => { if (block.length) { const t = parseMdTable(block.join('\n')); if (t) tables.push(t) } block = [] }
  for (const raw of body.split('\n')) {
    if (/^\s*\|/.test(raw)) block.push(raw)
    else flush()
  }
  flush()
  return tables
}
function tableRecords(table, spec) {
  if (!table) return []
  const idx = Object.fromEntries(Object.entries(spec).map(([k, rx]) => [k, colIndex(table.headers, rx)]))
  return table.rows.map(row => Object.fromEntries(Object.entries(idx).map(([k, i]) => [k, i === -1 ? '' : String(row[i] || '').trim()])))
}
// One entry per table row by full name. extractStakeholders keys people by
// first name for trust signals, so two people called Sam would collapse there.
function graphStakeholders(eng) {
  const signals = extractStakeholders(eng)
  const out = []
  for (const { name, role } of stakeholderRows(readClean(eng, 'stakeholders.md'))) {
    const match = signals.find(p => p.name === name)
    out.push({ name, role, signal: match ? match.signal : undefined })
  }
  for (const p of signals) if (p.source === 'signal' && !out.some(o => o.name === p.name)) out.push(p)
  return out
}
function graphInputs(eng) {
  const success = stripTemplateNoise(readClean(eng, 'success.md'))
  const field = label => ((success.match(new RegExp('^\\*\\*' + label + ':\\*\\*[^\\S\\n]*(.*)$', 'mi')) || [])[1] || '').trim()
  const risksMd = stripTemplateNoise(readClean(eng, 'risks.md')).split(/^#{1,6}\s+Retired\b/im)[0]
  const riskTable = parseMdTable(risksMd)
  const terrain = readClean(eng, 'terrain.md')
  const domain = tablesInSection(terrain, 'Domain map')
  const pick = rx => domain.find(t => rx.test(t.headers[0] || ''))
  const opTable = tablesInSection(terrain, 'Operating map')[0]
  const assumptionTable = parseMdTable(stripTemplateNoise(readClean(eng, 'assumptions.md')))
  // Bounded work: a table past MAX_ROWS is read up to the cap and reported.
  const truncated = [], cappedTables = []
  const cap = (list, label) => { if (list.length > graphLib.MAX_ROWS) { truncated.push(`${graphLib.MAX_ROWS} in ${label}`); cappedTables.push(label); return list.slice(0, graphLib.MAX_ROWS) } return list }
  const input = {
    sourceReference,
    sourceReferences,
    acceptanceName: require('./lib/value-ledger').acceptanceName,
    stakeholders: graphStakeholders(eng),
    success: { doneWhen: field('Done when'), signer: field('Stakeholder who signs off') },
    decisions: [...datedDecisions(readClean(eng, 'decisions.md')), ...undatedDecisions(readClean(eng, 'decisions.md'))],
    decisionRights: decisionRightsRows(stripTemplateNoise(readClean(eng, 'stakeholders.md'))),
    valueRows: parseValueLedger(eng).rows,
    risks: extractRisks(eng),
    riskOwners: tableRecords(riskTable && colIndex(riskTable.headers, /^risk$/i) !== -1 ? riskTable : null, { risk: /^risk$/i, owner: /^owner$/i }),
    assumptions: tableRecords(assumptionTable && colIndex(assumptionTable.headers, /^assumption$/i) !== -1 ? assumptionTable : null, { assumption: /^assumption$/i, status: /^status$/i, blast: /blast/i, evidence: /evidence/i }),
    exceptions: tableRecords(opTable, { exception: /exception|break/i, notices: /notices/i, system: /system of record/i, evidence: /evidence/i }),
    entities: tableRecords(pick(/^entity/i), { entity: /^entity/i, meaning: /^meaning$/i, identifier: /identifier/i, system: /system of record/i, related: /related/i, changedBy: /create|change/i, evidence: /evidence/i, status: /^status$/i }),
    terms: tableRecords(pick(/^term$/i), { term: /^term$/i, where: /team|system/i, meaning: /meaning/i, evidence: /evidence/i }),
    conflicts: tableRecords(pick(/^conflict$/i), { conflict: /^conflict$/i, sources: /sources/i, decider: /decides/i, next: /next/i, status: /status/i }),
  }
  for (const [key, label] of [['stakeholders', 'stakeholders.md'], ['decisions', 'decisions.md'], ['decisionRights', 'the decision-rights table'],['valueRows', 'the value ledger'], ['risks', 'risks.md'], ['riskOwners', 'the risk owner table in risks.md'], ['assumptions', 'assumptions.md'], ['exceptions', 'the operating map'], ['entities', 'the domain map'], ['terms', 'the terms table'], ['conflicts', 'the conflicts table']]) {
    input[key] = cap(input[key], label)
  }
  input.truncated = [...new Set(truncated)]
  input.cappedTables = [...new Set(cappedTables)]
  return input
}
// Labels are masked before they are cut, so a cut never splits an identifier
// out of the masking pattern. The dashboard keeps its own report policy.
function engagementGraph(eng, { mask = text => masking.mask(text) } = {}) {
  return graphLib.buildGraph(graphInputs(eng), { subjectKey: signalSubjectKey, mask })
}

function cmdGraph(args = []) {
  const eng = resolveEngagement()
  if (!eng) { console.error(`no engagement - run: ${FDE} resume --init <name>`); process.exit(2) }
  const known = new Set(['--json', '--mermaid', '--gaps', '--about', '--hops'])
  const bad = args.find((a, i) => a.startsWith('-') && !known.has(a) && !['--about', '--hops'].includes(args[i - 1]))
  if (bad) { console.error(`unknown option ${bad}\nusage: fde graph [--json|--mermaid|--gaps] [--about <words> [--hops 1|2]]`); process.exit(2) }
  let graph = engagementGraph(eng)
  const aboutIdx = args.indexOf('--about')
  if (aboutIdx !== -1) {
    const query = args.slice(aboutIdx + 1).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--hops').join(' ').trim()
    if (!query) { console.error('usage: fde graph --about <words> [--hops 1|2]'); process.exit(2) }
    const hopsIdx = args.indexOf('--hops')
    const hops = hopsIdx !== -1 ? Number(args[hopsIdx + 1]) : 1
    if (![1, 2].includes(hops)) { console.error('--hops must be 1 or 2'); process.exit(2) }
    const hits = graphLib.search(graph, query, { limit: 5 })
    if (!hits.length) {
      // A miss only covers the rows the graph read. Say so before any negative.
      if (args.includes('--json')) {
        console.log(JSON.stringify({ engagement: engagementSlugFromPath(eng), derivedFrom: '.fde/', readOnly: true, query, matches: 0, nodes: [], edges: [], gaps: [], coverage: graph.coverage }, null, 2))
      } else if (graph.coverage.complete) {
        console.log(`NOT IN THE RECORD - no node matches "${query}". Ask the customer or record it; do not guess.`)
      } else {
        console.log(`No match for "${query}" in the rows checked. ${graphLib.coverageNote(graph.coverage)} Read the source file before you say it is not in the record.`)
      }
      return
    }
    const ids = new Set(), links = new Set()
    for (const h of hits) {
      const near = graphLib.neighbors(graph, h.node.id, hops)
      near.nodes.forEach(n => ids.add(n.id)); near.edges.forEach(e => links.add(e))
    }
    graph = { ...graph, nodes: graph.nodes.filter(n => ids.has(n.id)), edges: [...links], gaps: graph.gaps.filter(g => g.ids.some(id => ids.has(id))) }
  }
  if (args.includes('--json')) {
    const { multiSystem, unsourcedRows, truncated, coverage, ...out } = graph
    console.log(JSON.stringify({ engagement: engagementSlugFromPath(eng), derivedFrom: '.fde/', readOnly: true, summary: graphLib.summary(graph), coverage, ...out }, null, 2))
  } else if (args.includes('--mermaid')) {
    console.log(graphLib.toMermaid(graph))
  } else if (args.includes('--gaps')) {
    if (!graph.coverage.complete) console.log(`${graphLib.coverageNote(graph.coverage)} Gaps below cover only the rows checked.`)
    if (!graph.gaps.length) console.log(graph.coverage.complete ? 'No graph gaps found (judgment still yours).' : 'No graph gaps in the rows checked (judgment still yours).')
    if (!graph.nodes.length && !args.includes('--about')) console.log(graphLib.EMPTY_NOTE)
    graph.gaps.forEach((g, i) => console.log(`${i + 1}. ${g.text}`))
    if (graph.truncated.length) console.log(`Not read: rows beyond ${graph.truncated.join(', ')}.`)
  } else {
    console.log(graphLib.toText(graph, engagementSlugFromPath(eng)))
  }
}

function cmdDoctor(args = []) {
  const eng = resolveEngagement()
  if (!eng) { console.error(`no engagement - run: ${FDE} resume --init <name>`); process.exit(2) }
  const all = collectDoctorIssues(eng, { readiness: args.includes('--ready') })
  // --ready: an overdue next action is a warning, not a structural issue.
  const overdue = i => /^next action is overdue|"Also raised as next" line\(s\) in context\.md overdue/.test(i)
  const issues = args.includes('--ready') ? all.filter(i => !overdue(i)) : all
  console.log(`FDE DOCTOR - ${engagementSlugFromPath(eng)}`)
  printTriageBlock(eng)
  if (args.includes('--ready')) for (const w of all.filter(overdue)) console.log(`\nwarning: ${w}`)
  for (const c of findAmbiguousStakeholders(eng).filter(x => x.prefixOnly && !x.hyphenOnly)) {
    console.log(`\nhint: "${c.forms.slice(0, 3).join(' / ')}" - one name extends the other; if this is one person, consolidate in stakeholders.md`)
  }
  if (!issues.length) {
    console.log('\nOK - no structural issues (judgment still yours)')
    process.exit(0)
  }
  console.log(`\n${issues.length} issue(s):`)
  issues.forEach((i, n) => console.log(`  ${n + 1}. ${i}`))
  process.exit(1)
}

// Remove buried lines that contain a search term (secrets noticed hours later).
// Preview by default; --apply commits the scrub to the memory ledger.
const REDACT_FILES = [
  'decisions.md', 'risks.md', 'delivery.md', 'stakeholders.md', 'context.md',
  'brief.md', 'reality.md', 'assumptions.md', SIGNAL_LEDGER,
]

function cmdRedact(args) {
  const apply = args.includes('--apply')
  const term = args.filter(a => a !== '--apply').join(' ').trim()
  if (!term || term.length < 4) {
    console.error('usage: fde redact <term> [--apply]\n  preview locations containing <term>; --apply removes matching lines and commits the ledger')
    process.exit(1)
  }
  const eng = resolveEngagement({ forWrite: apply })
  if (!eng) { console.error(`no engagement - run: ${FDE} resume --init <name>`); process.exit(2) }
  const needle = term.toLowerCase()
  const hits = []
  for (const file of REDACT_FILES) {
    const abs = path.join(eng, file)
    if (!fs.existsSync(abs)) continue
    const md = readEng(eng, file)
    const lines = md.split('\n')
    lines.forEach((line, i) => {
      if (line.toLowerCase().includes(needle)) hits.push({ file, lineNo: i + 1, line })
    })
  }
  if (!hits.length) {
    console.log('redact: no matching lines')
    return
  }
  console.log(`REDACT - ${hits.length} matching line(s); content withheld`)
  hits.slice(0, 20).forEach(h => console.log(`  ${h.file}:${h.lineNo}`))
  if (hits.length > 20) console.log(`  … +${hits.length - 20} more`)
  if (!apply) {
    console.log('\nPreview only. Remove and commit:  fde redact <term> --apply')
    console.log('Note: git history still holds prior commits - rotate the real secret.')
    return
  }
  const removesMarker = md => {
    const lines = md.split('\n')
    const clean = stripControlChars(md)
    const markers = new RegExp(`${PRIVATE_TAG.source}|<!--|-->`, 'gi')
    for (const match of clean.matchAll(markers)) {
      const first = clean.slice(0, match.index).split('\n').length - 1
      const last = first + match[0].split('\n').length - 1
      if (lines.slice(first, last + 1).some(line => line.toLowerCase().includes(needle))) return true
    }
    return false
  }
  if ([...new Set(hits.map(h => h.file))].some(file => removesMarker(readEng(eng, file)))) {
    console.error('redact refused: a matching line contains a privacy delimiter. Remove the complete private block locally, preserving other privacy boundaries.')
    process.exitCode = 1
    return
  }
  ensureMemoryGit(eng)
  const touched = []
  for (const file of new Set(hits.map(h => h.file))) {
    const abs = path.join(eng, file)
    withFileLock(abs, () => {
      const before = readEng(eng, file)
      if (removesMarker(before)) throw new Error('redact refused: privacy delimiter changed during review')
      const after = before.split('\n').filter(line => !line.toLowerCase().includes(needle)).join('\n')
      if (after === before) return
      atomicWriteFile(abs, after.endsWith('\n') || after === '' ? after : after + '\n')
      touched.push(file)
    })
  }
  if (!touched.length) {
    console.log('nothing changed')
    return
  }
  const hash = commitMemory(eng, `redact ${hits.length} line(s)`, { files: touched })
  console.log(`redacted ${hits.length} line(s) in ${touched.join(', ')}${hash ? ` @${hash}` : ''}`)
  console.log('rotate the real credential if this was a secret - history may still contain it')
}

function cmdPrep(args) {
  const eng = resolveEngagement()
  if (!eng) { console.error(`no engagement - run: ${FDE} resume --init <name>`); process.exit(2) }
  const label = args.join(' ').trim() || 'next meeting'
  // Grounded brief: only text already in .fde/. No invention (Rowboat meeting-prep rule).
  console.log(`MEETING PREP - ${label}`)
  console.log('(grounded in local .fde/ only - if a fact is missing, it is missing)\n')
  const pending = pendingSummary(readClean(eng, 'context.md'))
  if (pending) console.log(masking.mask(pending) + '\n')
  console.log(resumeTriage(eng))
  const owner = readOwner(eng)
  const head = memoryHead(eng)
  if (owner || head) console.log(`  record: ${owner ? owner.email : '?'}${head ? `  @${head}` : ''}`)

  const people = extractStakeholders(eng).slice(0, 8)
  console.log('\nStakeholders (table + signal history)')
  if (!people.length) console.log('  (none yet - log contacts with --signal)')
  else people.forEach(p => console.log(`  [${p.signal}] ${p.name}${p.role ? ` - ${p.role}` : ''}${p.note ? ` · ${clipLine(masking.mask(p.note), 60)}` : ''}`))

  const risks = extractRisks(eng).slice(0, 5)
  console.log('\nOpen risks (table + dated bullets)')
  if (!risks.length) console.log('  (none logged)')
  else risks.forEach(r => console.log(`  [${r.severity}] ${clipLine(masking.mask(r.text), 100)}`))

  const success = firstLine(readClean(eng, 'success.md'), 160)
  console.log('\nSuccess looks like')
  console.log(success ? `  ${success}` : '  (success.md empty)')

  // Newest first, by date: an entry appended late with an older date is not
  // the most recent. "[undated]" entries are listed after, marked.
  const decisionsMd = readClean(eng, 'decisions.md')
  const decisions = datedDecisions(decisionsMd).filter(d => /^\s*[-*]\s*\[/.test(d.text)).slice(-5).reverse()
  const undatedDecisions = decisionsMd.split('\n').filter(l => UNDATED_ENTRY_RE.test(l)).slice(-3)
  console.log('\nRecent decisions')
  if (!decisions.length && !undatedDecisions.length) console.log('  (none logged)')
  decisions.forEach(d => console.log(`  ${clipLine(masking.mask(d.text.split('\n')[0].trim()), 120)}`))
  undatedDecisions.forEach(l => console.log(`  ${clipLine(masking.mask(l.trim()), 120)}  (undated: not ranked by date)`))

  const next = nextActionLine(readClean(eng, 'context.md'))
  console.log('\nWalk in with')
  console.log(next ? `  ${next}` : '  (set ## Next action in context.md)')
}

function cmdGarden(args) {
  const apply = args.includes('--apply')
  const eng = resolveEngagement({ forWrite: apply })
  if (!eng) { console.error(`no engagement - run: ${FDE} resume --init <name>`); process.exit(2) }
  const gitHealth = memoryGitHealthy(eng)
  // Gardener contract (from Rowboat note_curation): no new facts, no deleted substance,
  // reversible via git when healthy, confirm before apply. Mechanical only - no LLM rewrite.
  if (gitHealth.ok) {
    console.log('TIDY (contract: no new facts · no deleted substance · reversible via memory git)')
  } else if (gitHealth.reason === 'broken') {
    console.log('TIDY (contract: no new facts · no deleted substance · ⚠ memory git BROKEN - NOT reversible until ledger is repaired)')
  } else {
    console.log('TIDY (contract: no new facts · no deleted substance · ⚠ memory not git-versioned - NOT reversible)')
  }
  console.log(resumeTriage(eng))
  if (!gitHealth.ok) {
    console.log(
      gitHealth.reason === 'broken'
        ? '\n⚠ ledger is UNVERSIONED (corrupt .git). Repair before trusting tidy apply: mv .fde/.git .fde/.git.broken && run any fde write to re-init.'
        : '\n⚠ no memory git - tidy apply cannot create a reversible commit until the ledger exists.'
    )
  }
  const proposals = []
  const s = computeSignals(eng)
  if (s.stale) {
    proposals.push({
      id: 'reconfirm-signal',
      kind: 'manual',
      text: `Reconfirm stale ${s.trust} signal (${s.signalAge}d): fde log contact "…" --signal`,
    })
  }
  const dupes = findDuplicateOpenRisks(eng)
  if (dupes.length) {
    const sample = clipLine(maskDisplay((dupes[0][0] || '').replace(/\s+/g, ' ').trim()), 50)
    proposals.push({
      id: 'dedupe-risks',
      kind: 'apply',
      text: `Consolidate ${dupes.length} duplicate open-risk cluster(s) (e.g. "${sample}${sample.length >= 50 ? '…' : ''}") - keep first, retire echoes`,
      clusters: dupes,
    })
  }
  const ctx = readEng(eng, 'context.md')
  const sessionBlocks = []
  const lines = ctx.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^##\s+Session end\s+-\s+(\d{4}-\d{2}-\d{2})\b/)
    if (!m) continue
    const age = Math.floor((Date.now() - Date.parse(m[1])) / 86400000)
    if (age >= 60) sessionBlocks.push({ line: i, date: m[1], age })
  }
  if (sessionBlocks.length >= 3) {
    proposals.push({
      id: 'archive-sessions',
      kind: 'apply',
      text: `Archive ${sessionBlocks.length} session-end blocks older than 60d into context-archive.md`,
      sessionBlocks,
    })
  }
  const dirty = memoryDirtyManual(eng)
  if (dirty.length) {
    proposals.push({
      id: 'bless-manual',
      kind: 'apply',
      text: `Bless ${dirty.length} hand-written file(s) into the ledger: ${dirty.slice(0, 5).join(', ')}${dirty.length > 5 ? '…' : ''}`,
      files: dirty,
    })
  }
  if (!proposals.length) {
    console.log('\nNothing to tidy.')
    return
  }
  console.log(`\n${proposals.length} proposal(s):`)
  proposals.forEach((p, i) => console.log(`  ${i + 1}. [${p.kind}] ${p.text}`))
  if (!apply) {
    console.log('\nApply mechanical items only:  fde tidy --apply')
    console.log('Manual items stay yours. Every apply commits to memory git when the ledger is healthy.')
    return
  }
  if (!gitHealth.ok && gitHealth.reason === 'broken') {
    console.error('refusing tidy --apply while memory git is broken - repair the ledger first')
    process.exit(1)
  }
  ensureMemoryGit(eng)
  let applied = 0
  const touched = new Set()
  for (const p of proposals) {
    if (p.id === 'dedupe-risks') {
      const n = applyRiskDedupe(eng, p.clusters)
      if (n > 0) {
        applied++
        touched.add('risks.md')
        console.log(`applied: retired ${n} duplicate open-risk echo(s) → ## Retired`)
      }
      continue
    }
    if (p.id === 'bless-manual') {
      applied++
      for (const f of p.files) touched.add(f)
      console.log(`applied: bless ${p.files.join(', ')}`)
      continue
    }
    if (p.id !== 'archive-sessions') continue
    let archived
    try {
      archived = withFileLock(path.join(eng, 'context.md'), () => {
        const cutDates = new Set(p.sessionBlocks.map(b => b.date))
        const keep = []
        const archive = []
        let mode = 'keep'
        let buf = []
        const flush = () => {
          if (!buf.length) return
          ;(mode === 'archive' ? archive : keep).push(...buf)
          buf = []
        }
        for (const line of readEng(eng, 'context.md').split('\n')) {
          const m = line.match(/^##\s+Session end\s+-\s+(\d{4}-\d{2}-\d{2})\b/)
          if (m) {
            flush()
            mode = cutDates.has(m[1]) ? 'archive' : 'keep'
          } else if (/^##\s+/.test(line) && mode === 'archive') {
            flush()
            mode = 'keep'
          }
          buf.push(line)
        }
        flush()
        if (!archive.length) return false
        const archPath = path.join(eng, 'context-archive.md')
        withFileLock(archPath, () => {
          const prev = readEng(eng, 'context-archive.md') || '# Context archive\n\n'
          atomicWriteFile(archPath, prev.replace(/\n*$/, '\n\n') + archive.join('\n').trim() + '\n', { soft: true })
        }, { soft: true })
        atomicWriteFile(path.join(eng, 'context.md'), keep.join('\n').replace(/\n*$/, '\n'), { soft: true })
        return true
      }, { soft: true })
    } catch (e) {
      console.error(`tidy archive: ${e.message}`)
      process.exit(1)
    }
    if (!archived) continue
    applied++
    touched.add('context.md')
    touched.add('context-archive.md')
    console.log(`applied: archived ${p.sessionBlocks.length} old session-end blocks → context-archive.md`)
  }
  const hash = commitMemory(eng, 'tidy', { files: [...touched] })
  if (!applied) console.log('no mechanical proposals applied (manual items remain)')
  else console.log(`tidy done${hash ? ` @${hash}` : ''}`)
}

// Keep the first open-risk bullet per fingerprint; move later echoes under ## Retired.
function applyRiskDedupe(eng, clusters) {
  const p = path.join(eng, 'risks.md')
  return withFileLock(p, () => {
    let md = readEng(eng, 'risks.md')
    if (!md) return 0
    const echoTexts = new Set()
    for (const group of clusters) {
      for (let i = 1; i < group.length; i++) echoTexts.add(group[i])
    }
    if (!echoTexts.size) return 0
    const retiredLines = []
    const kept = []
    let inRetired = false
    let moved = 0
    for (const raw of md.split('\n')) {
      const t = raw.trim()
      if (/^#{1,6}\s+Retired\b/i.test(t)) {
        inRetired = true
        kept.push(raw)
        continue
      }
      if (!inRetired) {
        const m = t.match(/^-\s*\[(?:\d{4}-\d{2}-\d{2}|undated)\]\s*(?:\[@[^\]]+\]\s*)?(.*)$/)
        if (m && echoTexts.has(m[1].trim())) {
          retiredLines.push(raw)
          moved++
          continue
        }
      }
      kept.push(raw)
    }
    if (!moved) return 0
    let out = kept.join('\n')
    if (!/^#{1,6}\s+Retired\b/im.test(out)) {
      out = out.replace(/\n*$/, '\n\n## Retired\n')
    }
    const stamp = new Date().toISOString().slice(0, 10)
    const block = retiredLines.map(l => {
      const body = l.trim().replace(/^-\s*/, '')
      return `- [${stamp}] (tidy dedupe) ${body}`
    }).join('\n')
    out = appendUnderSection(out, 'Retired', block)
    atomicWriteFile(p, out.endsWith('\n') ? out : out + '\n')
    return moved
  })
}

function engagementSlugFromPath(eng) {
  return path.basename(path.dirname(eng))
}

function cmdStatus(args) {
  const all = portfolioView(args)
  if (!fs.existsSync(ENGAGEMENTS_ROOT)) { console.log(`no engagements yet - ${FDE} resume --init <name>`); return }
  const rows = []
  if (all) {
    for (const d of fs.readdirSync(ENGAGEMENTS_ROOT)) {
      if (d.startsWith('.')) continue
      const eng = path.join(ENGAGEMENTS_ROOT, d, '.fde')
      if (!fs.existsSync(eng)) continue
      const s = computeSignals(eng)
      const note = clipLine(maskDisplay([s.memoryWarn, (s.dirtyFiles && s.dirtyFiles.length) ? `dirty:${s.dirtyFiles.length}` : '', s.reason || s.topRisk].filter(Boolean).join(' · ')), 70)
      rows.push({ name: d, phase: s.phase, trust: s.trust, signalAge: s.signalAge, stale: s.stale, updated: s.updated, reason: note, memoryWarn: s.memoryWarn, dirtyFiles: s.dirtyFiles, nextOverdue: s.nextOverdue, nextDue: s.nextDue, alsoNextOverdue: s.alsoNextOverdue, valueLines: valueLedgerStatusLines(eng, { compact: true }), aging: riskAge.agingRisks(readClean(eng, 'risks.md')).length, highRisks: extractRisks(eng).filter(r => r.severity === 'high').length, dueIn: s.nextDue ? riskAge.daysBetween(new Date().toISOString().slice(0, 10), s.nextDue) : null })
    }
  } else {
    const eng = resolveEngagement()
    if (!eng) {
      console.error(`no engagement bound to this workspace.\nrun: ${FDE} resume --init <name>   or   ${FDE} status --all`)
      process.exit(2)
    }
    const s = computeSignals(eng)
    const note = clipLine(maskDisplay([s.memoryWarn, (s.dirtyFiles && s.dirtyFiles.length) ? `dirty:${s.dirtyFiles.length}` : '', s.reason || s.topRisk].filter(Boolean).join(' · ')), 70)
    rows.push({ name: engagementSlugFromPath(eng), phase: s.phase, trust: s.trust, signalAge: s.signalAge, stale: s.stale, updated: s.updated, reason: note, memoryWarn: s.memoryWarn, dirtyFiles: s.dirtyFiles, nextOverdue: s.nextOverdue, nextDue: s.nextDue, alsoNextOverdue: s.alsoNextOverdue, valueLines: valueLedgerStatusLines(eng), aging: riskAge.agingRisks(readClean(eng, 'risks.md')).length, highRisks: extractRisks(eng).filter(r => r.severity === 'high').length, dueIn: s.nextDue ? riskAge.daysBetween(new Date().toISOString().slice(0, 10), s.nextDue) : null })
  }
  if (!rows.length) { console.log('no engagements yet'); return }
  // `new` sorts last: nothing to act on yet, unlike a green somebody confirmed.
  const order = { RED: 0, amber: 1, green: 2, new: 3 }
  // Inside one trust band, the client that needs attention first comes first:
  // an overdue next action, then a next action due within 7 days, then open
  // risks that stayed open 14+ days, then high open risks. Ties keep name order.
  const urgency = r => (r.nextOverdue ? 1000 : 0) + (r.dueIn != null && r.dueIn >= 0 && r.dueIn <= 7 ? 100 : 0) + Math.min(r.aging, 9) * 10 + Math.min(r.highRisks, 9)
  rows.sort((a, b) => (order[a.trust] - order[b.trust]) || (urgency(b) - urgency(a)) || a.name.localeCompare(b.name))
  console.log((all ? 'FDE PORTFOLIO' : 'FDE STATUS') + ' - value first, then trust\n')
  for (const r of rows) {
    for (const line of r.valueLines) console.log(line)
    // "amber?" = structured signal went stale (>21d) - reconfirm before trusting it
    // "new" = nobody has been asked yet; green is reserved for asked-and-fine.
    const label = r.trust + (r.stale ? '?' : '')
    const sig = r.signalAge != null ? `signal ${r.signalAge}d old${r.stale ? ' (STALE - reconfirm)' : ''}  ` : ''
    console.log(`  [${label.padEnd(6)}] ${r.name.padEnd(24)} phase:${(r.phase === '?' ? 'unset' : r.phase).padEnd(10)} updated:${r.updated.padEnd(8)} ${sig}${r.reason}`)
    if (r.memoryWarn) console.log(`           memory: ${r.memoryWarn}`)
    if (r.nextOverdue) console.log(`           next action overdue (due ${r.nextDue}) - do it or set a new date in context.md`)
    else if (r.dueIn != null && r.dueIn >= 0 && r.dueIn <= 7) console.log(`           next action due in ${r.dueIn}d (${r.nextDue})`)
    if (r.aging) console.log(`           aging: ${r.aging} open risk(s) ${riskAge.AGING_DAYS}+ days old - escalate or retire`)
    if (r.alsoNextOverdue && r.alsoNextOverdue.length) console.log(`           also raised as next: ${r.alsoNextOverdue.length} overdue (due ${r.alsoNextOverdue.join(', ')}) - do it or drop it in context.md`)
    if (r.dirtyFiles && r.dirtyFiles.length) {
      console.log(`           ⚠ dirty (uncommitted manual edits): ${r.dirtyFiles.slice(0, 5).join(', ')}`)
    }
  }
  if (!all) console.log('\n(current engagement only - pass --all for the full portfolio)')
  if (!all) {
    const current = resolveEngagement()
    if (current) for (const line of hygieneTriageLines(current)) console.log(line)
  }
  console.log('\ntrust: worst active [signal:x] across stakeholders (latest per person) - a green from B cannot clear an amber/red on A; keyword heuristic only when none exists.')
}


// ---------- dashboard (deterministic markdown → one local HTML) ----------

const render = require("./lib/render")

function gatherEngagements(opts = {}) {
  const list = []
  if (opts.only) {
    list.push({ name: engagementSlugFromPath(opts.only), dir: opts.only, signals: computeSignals(opts.only) })
    return list
  }
  if (!fs.existsSync(ENGAGEMENTS_ROOT)) return list
  for (const d of fs.readdirSync(ENGAGEMENTS_ROOT).sort()) {
    if (d.startsWith('.')) continue
    const eng = path.join(ENGAGEMENTS_ROOT, d, '.fde')
    if (!fs.existsSync(eng)) continue
    list.push({ name: d, dir: eng, signals: computeSignals(eng) })
  }
  return list
}

function cmdDashboard(args) {
  const all = portfolioView(args)
  const outIdx = args.indexOf('--out')
  const outPath = outIdx !== -1 && args[outIdx + 1]
    ? path.resolve(args[outIdx + 1].replace(/^~/, HOME))
    : path.join(ENGAGEMENTS_ROOT, all ? 'fieldbook.html' : 'fieldbook-current.html')
  let engagements
  if (all) {
    engagements = gatherEngagements()
  } else {
    const eng = resolveEngagement()
    if (!eng) {
      console.error(`no engagement bound to this workspace.\nrun: ${FDE} resume --init <name>   or   ${FDE} dashboard --all`)
      process.exit(2)
    }
    engagements = gatherEngagements({ only: eng })
  }
  const counts = { green: 0, amber: 0, RED: 0, new: 0 }
  engagements.forEach(e => { counts[e.signals.trust]++ })
  const today = render.formatToday(new Date())

  // enrich each engagement with everything the read-only fieldbook renders -
  // next action + last-session excerpt (reused from context.md), brief/reality
  // one-liners, sector/overlay, days elapsed, and the four structured widgets.
  engagements.forEach(e => {
    const ctx = readClean(e.dir, 'context.md')
    e.next = (sectionBody(ctx, 'Next action', { lastNonEmpty: true }).split('\n').find(l => l.trim()) || '').trim()
    e.next = e.next.replace(/^[-*]\s+/, '')
    e.hasNext = !!e.next
    e.lastSession = firstLine(sectionBody(ctx, 'Current state'), 240)
    // 220, not 140 - now that brief/reality each get their own full-width
    // line instead of sharing one, a shorter cap just meant more sentences
    // cut off mid-thought for no reason.
    e.brief = firstLine(readClean(e.dir, 'brief.md'), 220)
    const reality = parseReality(readClean(e.dir, 'reality.md'), 220)
    e.reality = reality.line
    e.realityMissing = reality.missing
    e.overlay = detectOverlay(e.dir)
    e.days = daysElapsed(e.dir)
    e.phaseLabel = phaseLabel(e.signals.phase)
    e.stakeholders = extractStakeholders(e.dir)
    e.risks = extractRisks(e.dir)
    e.log = extractLog(e.dir)
    e.stats = extractStats(e.dir)
    e.valueRows = parseValueLedger(e.dir).rows
    try { e.graph = engagementGraph(e.dir, { mask: maskDisplay }) } catch (_) { e.graph = null }
    e.hasSigner = !deliverySummaryFor(e.dir).gaps.some(g => g.kind === 'signer')
    e.highRisks = e.risks.filter(r => r.severity === 'high').length
    e.quiet = e.signals.ageDays !== Infinity && e.signals.ageDays >= 3
    e.slug = slugify(e.name)
    // reference documents, not logs - shown collapsed in a "More" block so
    // trust-profile.md (sacred data, AI policy) stays visible, never dropped
    e.moreSections = [
      ['success.md', 'Success & scope'],
      ['terrain.md', 'Terrain'],
      ['trust-profile.md', 'Trust profile'],
    ].map(([f, title]) => [title, readClean(e.dir, f)])
    .filter(([, md]) => render.hasRealContent(md))
    .map(([title, md]) => ({ title, html: render.mdBlockHtml(maskDisplay(md), parseMdTable) }))
    e.searchBlob = render.escapeHtml(maskDisplay([
      e.name, e.next, e.lastSession, e.reality, e.brief,
      ...e.log.map(g => g.text), ...e.risks.map(r => r.text),
      ...e.stakeholders.map(p => `${p.name} ${p.role} ${p.note}`),
      ...e.moreSections.map(s => s.title),
      ...e.valueRows.map(r => `${r.slice} ${r.promised} ${r.measured} ${r.accepted} ${r.evidence}`),
    ].join(' ').toLowerCase()))
  })

  const html = render.buildFieldbookHtml({ engagements: maskReport(engagements), today, generatedAt: new Date().toISOString() })

  try {
    const isRecordPath = p => p.split(path.sep).some(part => ['.fde', '.git'].includes(part.toLowerCase()))
    if (isRecordPath(outPath)) throw new Error('save the dashboard outside .fde/ and .git/; these folders hold records, not reports')
    let existingParent = path.dirname(outPath)
    while (!fs.existsSync(existingParent)) existingParent = path.dirname(existingParent)
    if (isRecordPath(fs.realpathSync(existingParent))) throw new Error('save the dashboard outside .fde/ and .git/; this path points into a record folder')
    fs.mkdirSync(path.dirname(outPath), { recursive: true })
    if (isRecordPath(fs.realpathSync(path.dirname(outPath)))) throw new Error('save the dashboard outside .fde/ and .git/; this path points into a record folder')
    atomicWriteFile(outPath, html)
  } catch (e) {
    failFs(e, 'write fieldbook', outPath)
  }
  console.log(`fieldbook → ${outPath}`)
  console.log(`${engagements.length} engagement(s) rendered · ${counts.RED} red / ${counts.amber} amber / ${counts.green} green / ${counts.new} new · 0 tokens (pure render)`)
  if (!all) {
    const current = resolveEngagement()
    if (current) for (const line of hygieneTriageLines(current)) console.log(line)
  }
  if (args.includes('--open')) {
    // arg-array form: the path is never interpolated into a shell string.
    const [bin, pre] = process.platform === 'darwin' ? ['open', []]
      : process.platform === 'win32' ? ['cmd', ['/c', 'start', '']]
      : ['xdg-open', []]
    try { execFileSync(bin, [...pre, outPath], { stdio: 'ignore', timeout: 5000 }) } catch (_) {}
  } else {
    console.log('open it:  double-click the file, or run with --open')
  }
}

// ---------- vault (a window onto the fieldbook, not a second copy of it) ----------
// Obsidian skips any path starting with "." - so ~/fde-engagements as a vault shows
// nothing, because every client's record lives inside .fde/. The answer is a derived
// vault: generated from .fde/, rebuilt from scratch each run, gitignored, never read
// back. That is also where redaction belongs (`--redacted` for a shared screen).

// Stamped into the vault so a stale folder is identifiable. Best-effort: a
// missing package.json must not stop an FDE generating their vault.
function cliVersion() {
  for (const file of [path.join(__dirname, 'package.json'), path.join(__dirname, '..', 'package.json')]) {
    try {
      const metadata = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (metadata.name === 'fdeops' && typeof metadata.version === 'string') return metadata.version
    } catch (_) {}
  }
  return ''
}

function valueLedgerRows(eng) {
  return parseValueLedger(eng).rows.map(row => ({
    slice: row.slice, promised: row.promised,
    acceptedBy: row.state === 'accepted' ? row.accepted : '',
  }))
}

function isInside(child, parent) {
  const rel = path.relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

// Containment must be judged on the real path: a symlinked parent
// (ln -s ~/fde-engagements /tmp/l; --out /tmp/l/vault) resolves textually to
// somewhere harmless while writing inside the engagements root. The vault target
// usually does not exist yet, so resolve the deepest ancestor that does.
function realPathish(p) {
  let cur = p
  const tail = []
  for (let i = 0; i < 64; i++) {
    try {
      return path.join(fs.realpathSync(cur), ...tail)
    } catch (e) {
      if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') return p
      const parent = path.dirname(cur)
      if (parent === cur) return p
      tail.unshift(path.basename(cur))
      cur = parent
    }
  }
  return p
}

// `fde vault` deletes its output directory before rebuilding, so the only
// acceptable targets are a fresh path or a folder this command wrote before
// (proved by its stamp file). Never the engagements root, never $HOME.
function resolveVaultOut(args, redacted) {
  const outIdx = args.indexOf('--out')
  const raw = outIdx !== -1 ? String(args[outIdx + 1] || '').trim() : ''
  if (outIdx !== -1 && !raw) {
    console.error('--out needs a directory path')
    process.exit(1)
  }
  const out = raw
    ? path.resolve(raw.replace(/^~(?=$|\/)/, HOME))
    : path.join(HOME, redacted ? 'fde-vault-redacted' : 'fde-vault')

  const refuse = (why) => {
    console.error(`refused: will not build the vault at ${out} - ${why}`)
    process.exit(1)
  }
  // The symlink check reads the path as given; every containment check reads it
  // resolved, so a link cannot smuggle the target past them.
  try {
    if (fs.lstatSync(out).isSymbolicLink()) {
      refuse('it is a symlink - a rebuild would delete whatever it points at')
    }
  } catch (e) {
    if (e.code !== 'ENOENT') failFs(e, 'check', out)
  }
  const canon = realPathish(out)
  const engRoot = realPathish(ENGAGEMENTS_ROOT)
  const realHome = realPathish(HOME)
  for (const p of new Set([out, canon])) {
    if (p === path.parse(p).root) refuse('that is the filesystem root')
    if (p === HOME || p === realHome) refuse('the vault directory is deleted and rebuilt on every run')
    if (p.split(path.sep).includes('.fde')) refuse('that is inside a fieldbook; .fde/ is the source of truth')
    for (const root of new Set([ENGAGEMENTS_ROOT, engRoot])) {
      if (isInside(p, root) || isInside(root, p)) refuse('it would contain or sit inside your engagements root')
    }
  }
  try {
    const st = fs.lstatSync(out)
    if (!st.isDirectory()) refuse('it exists and is not a directory')
    const entries = fs.readdirSync(out)
    if (entries.length && !entries.includes(vault.STAMP)) {
      refuse(`it already holds files fde vault did not write (no ${vault.STAMP}). Pick an empty path with --out`)
    }
  } catch (e) {
    if (e.code !== 'ENOENT') failFs(e, 'check', out)
  }
  return out
}

function cmdVault(args) {
  const redacted = args.includes('--redacted')
  const all = !args.includes('--current')
  const out = resolveVaultOut(args, redacted)

  let engagements
  if (all) {
    engagements = gatherEngagements()
  } else {
    const eng = resolveEngagement()
    if (!eng) {
      console.error(`no engagement bound to this workspace.\nrun: ${FDE} resume --init <name>   or   ${FDE} vault`)
      process.exit(2)
    }
    engagements = gatherEngagements({ only: eng })
  }

  const SECTION_FILES = ['decisions', 'risks', 'delivery', 'stakeholders', 'terrain', 'success', 'trust-profile']
  const ALWAYS = new Set(['decisions', 'risks', 'delivery'])
  engagements.forEach(e => {
    const ctx = readClean(e.dir, 'context.md')
    e.next = (sectionBody(ctx, 'Next action', { lastNonEmpty: true }).split('\n').find(l => l.trim()) || '').trim()
    e.brief = firstLine(readClean(e.dir, 'brief.md'), 400)
    const reality = parseReality(readClean(e.dir, 'reality.md'), 400)
    e.reality = reality.line || reality.missing
    e.overlay = detectOverlay(e.dir)
    e.days = daysElapsed(e.dir)
    e.stakeholders = extractStakeholders(e.dir)
    e.log = extractLog(e.dir)
    e.valueRows = valueLedgerRows(e.dir)
    e.pages = {}
    for (const f of SECTION_FILES) {
      if (!fs.existsSync(path.join(e.dir, `${f}.md`))) continue
      // stripTemplateNoise: the instruction comments are for whoever writes the
      // fieldbook, not for whoever reads it in Obsidian.
      const body = stripTemplateNoise(readClean(e.dir, `${f}.md`))
      if (!ALWAYS.has(f) && !render.hasRealContent(body)) continue
      e.pages[f] = body
    }
  })

  const files = vault.buildVaultFiles({
    engagements: maskReport(engagements),
    today: render.formatToday(new Date()),
    redacted,
    engagementsRoot: maskReport(ENGAGEMENTS_ROOT),
    version: cliVersion(),
  })

  // Fresh every run: a client dropped from the portfolio, or a page that stopped
  // having content, must not linger as a stale note.
  rmTreeQuiet(out)
  try {
    fs.mkdirSync(out, { recursive: true })
  } catch (e) {
    failFs(e, 'create vault', out)
  }
  for (const f of files) {
    const target = path.join(out, f.rel)
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true })
    } catch (e) {
      failFs(e, 'create vault folder', target)
    }
    atomicWriteFile(target, f.content)
  }

  console.log(`vault → ${out}${redacted ? '  (redacted)' : ''}`)
  console.log(`${engagements.length} engagement(s) · ${files.length} pages · derived, gitignored, rebuilt on every run`)
  console.log('open it:  Obsidian → Open folder as vault → this folder, then start at Portfolio')
  if (!redacted) console.log(`sharing a screen with the sponsor?  ${FDE} vault --redacted`)
}

// ---------- demo (see the value before touching a real client) ----------
// Everything below runs the real commands against a throwaway engagement under
// ~/fde-engagements/.demo/ - the leading dot keeps it out of every portfolio
// listing (status --all, dashboard --all, resume's "existing:" line). Nothing
// here fabricates output: the fieldbook you see is what debrief/log actually
// wrote, so the demo cannot drift from the product.
const DEMO_SLUG = 'acme-payments'
const DEMO_NOTES = `Fictional kickoff transcript - Acme payments, meeting 2026-09-10

We need read-only access to the payments repo and the last 90 days of audit logs. [source: meeting 2026-09-10]
We agreed to settle on the existing Stripe connector instead of the in-house rewrite - Priya wants the Q3 audit clean first. [source: meeting 2026-09-10]
Proposed scope: repair reconciliation alerts; leave the connector rewrite out pending sponsor confirmation. [source: meeting 2026-09-10]
Risk: nobody can name who owns the reconciliation job; it has failed silently twice since March. [source: meeting 2026-09-10]
Priya Shah signs off on the acceptance test. [source: meeting 2026-09-10]
Priya is travelling for two weeks - Tom is the day-to-day contact. [source: meeting 2026-09-10]
Next action: get the reconciliation runbook from Tom before touching anything. [source: meeting 2026-09-10]

<private>
Priya hinted the previous vendor was let go mid-contract. Do not repeat this to the team.
</private>
`

// What `@fde land` drafts with the human in the chat. The CLI has no command for
// these two files by design (they are judgment, not appends), so the demo writes
// them and says so - the transcript stays honest either way.
const DEMO_LAND_ARTIFACTS = {
  'brief.md': `# Brief - Acme payments

**As stated:** clean up payment reconciliation before the Q3 audit.
**What we heard instead:** nobody owns the reconciliation job, and it fails silently.
**Proposed out of scope:** the in-house connector rewrite; sponsor confirmation is still required.
`,
  'success.md': `# Success

**Done when:** Replay a failed settlement in staging; its alert arrives at the on-call queue within 15 minutes.
**Primary value bucket:** risk-mitigation
**Baseline → target:** no reliable alert → an alert within 15 minutes of a simulated failure.
**Explicitly out of scope:** connector rewrite (proposed; not customer-approved).
**Stakeholder who signs off:** Priya Shah [source: meeting 2026-09-10]

Acceptance is pending. The named signer identifies authority, not an approval.
`,
}

function demoRoot() { return path.join(ENGAGEMENTS_ROOT, '.demo') }

// Piping the demo into a file or a docs snippet must not litter escape codes.
const DEMO_BOLD = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR
function demoHead(s) { return DEMO_BOLD ? `\x1b[1m${s}\x1b[0m` : s }

function demoStep(label, argv, cwd, env) {
  console.log(`\n${demoHead(label)}`)
  console.log(`  $ fde ${argv.join(' ')}\n`)
  const r = require('child_process').spawnSync(process.execPath, [__filename, ...argv], {
    cwd, env, encoding: 'utf8',
  })
  const out = `${r.stdout || ''}${r.stderr || ''}`.trimEnd()
  if (out) console.log(out.split('\n').map(l => `  ${l}`).join('\n'))
  // doctor exits 1 on hygiene findings, resume exits 2 when unbound: a demo step
  // failing means the product is broken, so surface it instead of pretending.
  if (r.status !== 0 && !(argv[0] === 'doctor')) {
    console.error(`\n  demo step failed (exit ${r.status}): fde ${argv.join(' ')}`)
    process.exit(1)
  }
  return out
}

function cmdDemo(args) {
  const root = demoRoot()
  if (args.includes('--clean')) {
    rmTreeQuiet(root)
    console.log(`removed ${root}\n(your real engagements under ${ENGAGEMENTS_ROOT} were not touched)`)
    return
  }
  // Always start from empty, so the demo is the same on the tenth run as the first.
  rmTreeQuiet(root)
  const workspace = path.join(root, 'acme-payments-repo')
  try {
    fs.mkdirSync(workspace, { recursive: true })
  } catch (e) { failFs(e, 'create demo workspace', workspace) }
  const notes = path.join(workspace, 'kickoff-notes.md')
  fs.writeFileSync(notes, DEMO_NOTES)
  const env = {
    ...process.env,
    FDEOPS_ENGAGEMENTS_ROOT: root,
    // the demo must resolve to its own sandbox, never to whatever the shell points at
    FDEOPS_ENGAGEMENT: '',
    FDEOS_ENGAGEMENT: '',
  }

  console.log(`
  fdeops demo - a fake client, real commands, nothing sent anywhere

  Sandbox:  ${root}
  Fake client: Acme (payments platform). This writes fictional notes, local Git history, and HTML inside the sandbox above.
  It resets that sandbox on repeat runs; real client records stay untouched.
  Allow under five minutes. Fictional proposal approval is automatic in this demo only.`)

  demoStep('1. Monday of week 1 - create the fieldbook for this client', ['resume', '--init', DEMO_SLUG], workspace, env)
  demoStep('2. You walk out of the kickoff with messy notes - hand them over', ['debrief', '--smart', notes], workspace, env)
  demoStep('3. Demo automatically confirms the fictional record (not customer acceptance)', ['debrief', '--apply'], workspace, env)
  demoStep('4. Say where you are in the engagement', ['log', 'phase', 'land'], workspace, env)
  const engDir = path.join(root, DEMO_SLUG, '.fde')
  console.log(`\n${demoHead('5. During land, @fde drafts the brief and the definition of done with you')}`)
  console.log('  (the two files the agent writes with you in the chat - not a CLI command)\n')
  for (const [file, body] of Object.entries(DEMO_LAND_ARTIFACTS)) {
    try { fs.writeFileSync(path.join(engDir, file), body) } catch (e) { failFs(e, 'write demo artifact', file) }
    console.log(`  → ${file}`)
  }
  // The header fields the agent fills during land, in place - the debrief content
  // below them stays untouched.
  const ctxPath = path.join(engDir, 'context.md')
  const ctx = fs.readFileSync(ctxPath, 'utf8')
    .replace(/^\*\*Engagement:\*\*\s*$/m, '**Engagement:** Acme payments reconciliation')
    .replace(/^\*\*Customer:\*\*\s*$/m, '**Customer:** Acme (fake - this is the demo)')
  fs.writeFileSync(ctxPath, ctx)
  console.log('  → context.md (engagement + customer header)')
  // Land them in the ledger the way the agent would, or every later step warns
  // about uncommitted manual edits - correct behaviour, wrong lesson for a demo.
  const landHash = commitMemory(engDir, 'land: brief + success', { files: [...Object.keys(DEMO_LAND_ARTIFACTS), 'context.md'] })
  if (landHash) console.log(`  memory @${landHash}`)
  demoStep('6. Add a fictional measured result with evidence, still awaiting customer acceptance', ['log', 'delivery', 'Reconciliation alert | risk-mitigation | alert within 15 minutes | alert in 8 minutes | pending | PR#42 staging replay | revert alert rule'], workspace, env)
  demoStep('7. Two days later, the sponsor goes quiet', ['log', 'contact', 'Priya has not replied to two emails about the runbook', '--signal', 'amber'], workspace, env)
  demoStep('8. Next morning, a fresh agent session with no memory of any of this', ['resume'], workspace, env)
  demoStep('9. A meeting in ten minutes - what do you walk in knowing?', ['prep', 'sponsor check-in'], workspace, env)
  demoStep('10. Six weeks later: "we never agreed to drop the rewrite"', ['receipts', 'rewrite'], workspace, env)
  demoStep('11. The whole engagement on one page', ['dashboard'], workspace, env)
  // cmdDashboard's default out path, computed rather than scraped from its output:
  // a HOME with a space in it truncates any whitespace-delimited parse.
  const html = path.join(root, 'fieldbook-current.html')

  console.log(`
  ${demoHead('What just happened')}

  - Every line above came from the real CLI - no canned output.
  - The kickoff notes became proposed asks, scope, dated decisions, risks, and a
    next action. This demo applied fictional notes automatically after showing REVIEW.
  - PR#42 is fictional evidence for a measured result. The ledger still says claimed:
    naming Priya as signer does not mean she accepted the result.
  - The <private> block in those notes never appears in resume, prep, receipts or
    the dashboard. Raw files still contain it: agent file reads and pasted text
    bypass this protection. Review reports before sharing; unmarked data may remain.
  - Tomorrow's session starts from the record instead of a blank chat.
${fs.existsSync(html) ? `\n  Open the fieldbook:  ${html}` : ''}

  ${demoHead('Your turn')}  (inside your own client's workspace)

    ${FDE} resume --init <client-name>

  Delete this demo whenever you like:  ${FDE} demo --clean
`)
}

function printUsage() {
  console.log(`fde - deterministic core of fdeops${FDE === 'fde' ? '' : `
  no fde command on your PATH? type ${FDE} in its place, or run once: npm i -g fdeops`}
  fde demo                 the whole loop on a fake client (fde demo --clean removes it)
  fde setup                three first-use choices (or --show for saved preferences)
  fde privacy              show masking capability and its boundaries
  fde scan                 day-1 recon of this repo (facts, no AI)
  fde resume               load this workspace's engagement memory (bounded)
  fde resume --full        load the complete context.md (no bound)
  fde resume --init <name> create + bind engagement for this workspace (rebind replaces)
  fde resume --bind        show what this workspace is bound to, and what resolves
  fde triage               TRIAGE block only (hooks / Cursor session entry)
  fde log <type> <text>    append decision|risk|delivery|contact (contact takes --signal red|amber|green; decision and contact take --date YYYY-MM-DD; delivery "Slice|Bucket|Promised|Measured|Accepted by|Evidence|Rollback" writes the value ledger; --force to allow secret-like text; end the text with [source: who, date] or it is saved as a CLAIM)
  fde log risk --retire    move matching open-risk bullets to ## Retired (--reason "<why>" [--owner <who>] go on the retired line)
  fde log accept "<slice>" "<who, YYYY-MM-DD>" [source: ...]  record a customer acceptance as a new ledger row for that slice (--date YYYY-MM-DD)
  fde log eval --verdict SHIP|NO-SHIP --golden P/T --threshold X --critical N [--date D]  append a dated eval run to evals.md in the standard receipt format (refuses SHIP when the numbers fail)
  fde log drill rollback|kill-switch --by "<name>" --result PASS|FAIL [--date D]  write the standard drill line to runbook.md ## Drill log
  fde log person "Who|Role|Signal|Last evidence|Notes"  add or update a row in the stakeholders.md people table (Signal: green|amber|red|unknown; left = no longer on this work, stops counting toward trust)
  fde log phase <phase>    set engagement phase (land|discover|plan|ship|outcome|close; build = ship); plan refuses open CRITICAL assumptions, close refuses failing close checks (--force moves on)
  fde log --undo           step back one write (up to 10): the last CLI log entry, phase change or whole debrief; refuses when a later change (owner set, tidy, redact, a hand commit) is on top; --skip drops that step and keeps its change
  fde debrief [file]       meeting notes → memory (prefixed lines; --dry-run; --force)
  fde debrief --smart      heuristic propose; REVIEW first (decided/asked/open/next/signer); --apply after one confirm
    --review              inspect the pending REVIEW after editing, without replacing it
    --allow-replay        explicitly apply already recorded sourced statements after review
    --replace-proposal    explicitly discard a pending review when proposing different notes
    --date YYYY-MM-DD     meeting date for dated entries (default: a date: line, front matter or first heading in the notes, else the entry is marked undated)
  fde ingest stage …       stage raw pull into <engagement>/.inbox/ (not .fde/)
  fde ingest list          list staged inbox items
  fde ingest propose <id>  smart-propose a staged item → .debrief-propose (confirm before apply)
  fde ingest apply         same as: fde debrief --apply
  fde prep [label]         grounded walk-in brief from existing .fde/ only
  fde graph [--json|--mermaid|--gaps] [--about <words> [--hops 1|2]]  read-only map of people, decisions, deliverables, terms and systems from .fde/
  fde doctor [--ready]     lint memory; --ready checks success before plan/build. Lint (stale signals, gaps). status/dashboard/resume print the same issues
  fde redact <term>        preview/remove lines containing a buried term (pass --apply to commit; subject never repeats the term)
  fde tidy [--apply]       propose consolidations; blesses hand-written dirty files when you apply
  fde owner [set email]    who keeps this engagement record
  fde recall <topic>       bounded, redacted source excerpts (--max-bytes 4096..65536)
  fde receipts <term>      source-backed records versus claims
  fde defend              sponsor readout: accepted assertions, claims, sources, gaps
  fde lint [file]          headline check for the newest Status / Exec narrative in delivery.md (or a draft file): every number sourced, max 25 words
  fde handoff [--out file] portable redacted packet; stdout by default, new file only
  fde status [--all|--current] value ledger, then trust (scope follows setup)
  fde dashboard [--all|--current] [--open] [--out <path>] fieldbook (scope follows setup)
  fde vault                derived Obsidian vault of every engagement (--current for one, --redacted for a shared screen, --out <dir>)
  hooks call these; you do not: capture (session-end snapshot), preserve (pre-compaction snapshot)
  env FDEOPS_ENGAGEMENTS_ROOT  override ~/fde-engagements (init/status/dashboard/registry)
  writes require a workspace bind (or FDEOPS_ENGAGEMENT) - folder-name match is read-only
  .fde/ is git-versioned locally for tamper-evident receipts (no remote, no telemetry)
  ingest is a sink only - source MCPs (Granola/Gmail/…) are user-configured; never ambient sync`)
}

const [cmd, ...rawArgs] = process.argv.slice(2)
let outputBudget
if (['resume', 'recall', 'handoff', 'defend'].includes(cmd) && !rawArgs.some(a => ['--full', '--init', '--bind', '--out'].includes(a))) {
  try { outputBudget = context.budgetArgs(rawArgs, (setupStore.read() || setup.DEFAULTS).context === 'compact' ? 4096 : 16384).maxBytes } catch (_) {}
}
require('./lib/masking').protectOutput(cmd === 'setup' && rawArgs.length === 1 && rawArgs[0] === '--show'
  ? require('./lib/masking').createMasking(ENGAGEMENTS_ROOT, { custom: false }) : masking, { maxBytes: outputBudget })
let args
try {
  args = rawArgs.map(arg => masking.restore(arg))
  for (const key of ['FDEOPS_ENGAGEMENT', 'FDEOS_ENGAGEMENT']) {
    if (process.env[key]) process.env[key] = masking.restore(process.env[key])
  }
  // Resolve privacy-state failures before a user-authorized argument write.
  args.forEach(arg => masking.mask(arg))
}
catch (e) { console.error(e.message); process.exit(1) }
if (args.includes('--help') || args.includes('-h') || cmd === 'help' || cmd === '--help' || cmd === '-h') {
  printUsage()
  process.exit(0)
}
try {
  if (cmd !== 'setup' && cmd !== 'privacy') preferences = setupStore.read() || setup.DEFAULTS
  const finishAsync = result => { if (result && typeof result.catch === 'function') result.catch(error => { console.error(error.message); process.exitCode = 1 }) }
switch (cmd) {
  case '--version': case '-v':
    console.log(cliVersion() || '(version unavailable)')
    break
  case 'setup': finishAsync(setup.command(setupStore, args)); break
  case 'privacy':
    if (args.length) { console.error('usage: fde privacy'); process.exitCode = 2; break }
    console.log(`FDEOps ${cliVersion() || '(version unavailable)'} - identifier masking enabled by default.\nCLI responses, smart proposals, handoff packets and ingest MCP results use local aliases.\nPatterns: common emails, international/US phones, SSN-shaped identifiers and supported credentials.\nNames and arbitrary sensitive prose are not automatically detected; mark them <private> or supply local custom terms with fde setup.\nRaw files, pasted chat and upstream MCP content bypass this protection. Local reports retain identifiers by default; fde setup can also mask newly generated report content.`)
    break
  case 'demo': cmdDemo(args); break
  case 'scan': cmdScan(); break
  case 'resume': finishAsync(cmdResume(args)); break
  case 'recall': cmdRecall(args); break
  case 'triage': cmdTriage(); break
  case 'log': cmdLog(args); break
  case 'debrief': cmdDebrief(args); break
  case 'ingest': cmdIngest(args); break
  case 'prep': cmdPrep(args); break
  case 'doctor': cmdDoctor(args); break
  case 'graph': cmdGraph(args); break
  case 'redact': cmdRedact(args); break
  // `garden` was the name through 3.11.x; it keeps working.
  case 'tidy':
  case 'garden': cmdGarden(args); break
  case 'owner': cmdOwner(args); break
  case 'receipts': cmdReceipts(args); break
  case 'lint': cmdLint(args); break
  case 'handoff': cmdHandoff(args); break
  case 'defend': cmdHandoff(args, 'Sponsor readout'); break
  case 'capture': cmdCapture(); break
  case 'preserve': cmdPreserve(); break
  case 'status': cmdStatus(args); break
  case 'dashboard': cmdDashboard(args); break
  case 'vault': cmdVault(args); break
  case 'help':
  case '-h':
  case '--help':
    printUsage()
    break
  default:
    printUsage()
    // Missing or unknown command must fail - exit 0 made typos look like success in scripts/hooks.
    process.exit(1)
}

} catch (error) {
  console.error(error && error.message ? error.message : "command failed")
  process.exitCode = 1
}
