#!/usr/bin/env node
'use strict'

/**
 * fdeops-graph MCP - read-only engagement graph for coding agents.
 * Every tool shells out to the local `fde graph` / `fde recall` commands, so
 * engagement resolution, <private> redaction and masking follow the CLI.
 * No tool writes, stages or applies anything. No network.
 * MCP stdio transport: newline-delimited JSON-RPC 2.0
 * (Content-Length frames are accepted on input).
 */

const fs = require('fs')
const path = require('path')
const os = require('os')
const masking = require('../../bin/lib/masking').createMasking(
  (process.env.FDEOPS_ENGAGEMENTS_ROOT || '').trim().replace(/^~/, os.homedir()) || path.join(os.homedir(), 'fde-engagements')
)
const { spawnSync } = require('child_process')

const PROTOCOL_VERSION = '2024-11-05'
const SERVER_NAME = 'fdeops-graph'
const SERVER_VERSION = require('./package.json').version
const MAX_TEXT = 48 * 1024

const ENGAGEMENT_PROP = {
  type: 'string',
  description:
    'Path to this client\'s .fde/ folder. Optional if FDEOPS_ENGAGEMENT is set or the process cwd is already bound.',
}
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

const TOOLS = [
  {
    name: 'graph_overview',
    description: 'Read-only map of the bound engagement: outcome, people, decisions, deliverables, risks, the customer\'s terms, systems of record and evidence, with gaps. Derived from the .fde/ record; it shows what the record says, not what is true.',
    inputSchema: { type: 'object', properties: { engagement: ENGAGEMENT_PROP } },
    annotations: READ_ONLY,
  },
  {
    name: 'graph_lookup',
    description: 'Look up a topic in the engagement record (exact word match, no guessing) and return the matching items with their links. Returns NOT IN THE RECORD when nothing matches: then ask the customer or record the fact; do not invent it. Use before acting on who decides, what was agreed, what a customer term means, or which system owns a record.',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'Words to look up, for example "vendor system of record" or "who approves purchase orders".' },
        hops: { type: 'integer', enum: [1, 2], description: 'Link depth around each match. Default 1.' },
        engagement: ENGAGEMENT_PROP,
      },
      required: ['question'],
    },
    annotations: READ_ONLY,
  },
  {
    name: 'graph_why',
    description: 'Explain one graph item: its file, status, every link in and out, and a bounded, redacted excerpt of the record lines that mention it. Use the id from graph_overview JSON or graph_export.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Item id from graph_overview or graph_export JSON, for example "entity-3" or "person-1".' },
        engagement: ENGAGEMENT_PROP,
      },
      required: ['id'],
    },
    annotations: READ_ONLY,
  },
  {
    name: 'graph_gaps',
    description: 'List gaps that only show when the record is read as a whole: people named as approver or owner who are not in stakeholders.md, a term owned by two systems with no conflict row, open conflicts with nobody who decides, and domain map rows with no evidence.',
    inputSchema: { type: 'object', properties: { engagement: ENGAGEMENT_PROP } },
    annotations: READ_ONLY,
  },
  {
    name: 'graph_export',
    description: 'Return the whole graph as JSON (nodes, links, gaps) or as a Mermaid flowchart with unconfirmed links dashed.',
    inputSchema: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['json', 'mermaid'], description: 'Default json.' },
        engagement: ENGAGEMENT_PROP,
      },
    },
    annotations: READ_ONLY,
  },
]

let readBuffer = Buffer.alloc(0)

function writeMessage(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`)
}

// MCP stdio frames messages by newline. Content-Length headers are tolerated on
// input only, so an LSP-style client still gets through.
function parseMessages() {
  const messages = []
  while (readBuffer.length) {
    if (/^Content-Length:/i.test(readBuffer.slice(0, 15).toString('utf8'))) {
      const headerEnd = readBuffer.indexOf('\r\n\r\n')
      if (headerEnd === -1) break
      const header = readBuffer.slice(0, headerEnd).toString('utf8')
      const match = header.match(/Content-Length:\s*(\d+)/i)
      if (!match) {
        readBuffer = readBuffer.slice(headerEnd + 4)
        continue
      }
      const length = parseInt(match[1], 10)
      const bodyStart = headerEnd + 4
      if (readBuffer.length < bodyStart + length) break
      const body = readBuffer.slice(bodyStart, bodyStart + length).toString('utf8')
      readBuffer = readBuffer.slice(bodyStart + length)
      try {
        messages.push(JSON.parse(body))
      } catch (_) {}
      continue
    }

    const newline = readBuffer.indexOf('\n')
    if (newline === -1) break
    const line = readBuffer.slice(0, newline).toString('utf8').trim()
    readBuffer = readBuffer.slice(newline + 1)
    if (!line) continue
    try {
      messages.push(JSON.parse(line))
    } catch (_) {}
  }
  return messages
}

function resolveFde() {
  const override = (process.env.FDEOPS_FDE || '').trim()
  if (override) return { cmd: override, prefix: [] }

  const local = path.join(__dirname, '..', '..', 'bin', 'fde.js')
  if (fs.existsSync(local)) return { cmd: process.execPath, prefix: [local] }

  return { cmd: 'fde', prefix: [] }
}

function fdeEnv() {
  const env = { ...process.env }
  for (const key of ['HOME', 'FDEOPS_ENGAGEMENT', 'FDEOPS_ENGAGEMENTS_ROOT']) {
    if (process.env[key] !== undefined) env[key] = process.env[key]
  }
  return env
}

function runFde(args, stdin, extraEnv) {
  const { cmd, prefix } = resolveFde()
  const result = spawnSync(cmd, [...prefix, ...args], {
    env: { ...fdeEnv(), ...(extraEnv || {}) },
    input: stdin ?? undefined,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout: 15000,
    killSignal: 'SIGKILL',
  })
  return {
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    status: result.status ?? (result.error ? 1 : 0),
    error: result.error ? String(result.error.message || result.error) : null,
  }
}

// A read-only server still must not become a way to read another customer or
// an arbitrary folder. Accept a bare client slug, or a path inside the
// engagements root; anything else is refused before the CLI runs.
const ENGAGEMENTS_ROOT = path.resolve((process.env.FDEOPS_ENGAGEMENTS_ROOT || '').trim().replace(/^~/, os.homedir()) || path.join(os.homedir(), 'fde-engagements'))
function engagementEnv(args) {
  if (!Object.prototype.hasOwnProperty.call(args, 'engagement')) return {}
  if (typeof args.engagement !== 'string' || !args.engagement.trim()) {
    throw new Error('engagement must be a non-empty string when supplied; no customer was selected')
  }
  const value = args.engagement.trim()
  const refuse = () => { throw new Error('engagement must be a client slug or a folder inside the engagements root; no customer was selected') }
  let root
  try { root = fs.realpathSync(ENGAGEMENTS_ROOT) } catch (_) { refuse() }
  const inside = p => p === root || p.startsWith(root + path.sep)
  let candidate
  if (/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(value) && !value.includes('..')) candidate = path.join(root, value)
  else {
    const expanded = value.replace(/^~/, os.homedir())
    if (!path.isAbsolute(expanded)) refuse()
    candidate = path.resolve(expanded)
  }
  // Resolve to the actual record folder, following symlinks, and pass that
  // exact path on, so the CLI cannot select a different folder.
  let record
  try {
    const real = fs.realpathSync(candidate)
    record = path.basename(real) === '.fde' ? real : fs.realpathSync(path.join(real, '.fde'))
  } catch (_) { refuse() }
  if (!inside(record) || !fs.statSync(record).isDirectory()) refuse()
  return { FDEOPS_ENGAGEMENT: record }
}

function cliPayload(out) {
  const payload = { stdout: out.stdout, stderr: out.stderr, status: out.status }
  if (out.error) payload.spawnError = out.error
  return payload
}

function toolResult(payload) {
  let text
  try {
    const clean = value => typeof value === 'string' ? masking.mask(value)
      : Array.isArray(value) ? value.map(clean)
      : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clean(item)])) : value
    const safe = clean(payload)
    text = typeof safe === 'string' ? safe : JSON.stringify(safe, null, 2)
  }
  catch (_) { return { isError: true, content: [{ type: 'text', text: 'privacy masking unavailable; no unmasked tool output returned' }] } }
  return { content: [{ type: 'text', text }] }
}

function toolError(payload) {
  const result = toolResult(payload)
  result.isError = true
  return result
}

function bounded(text) {
  const value = String(text || '')
  if (Buffer.byteLength(value) <= MAX_TEXT) return value
  return Buffer.from(value).subarray(0, MAX_TEXT).toString('utf8').replace(/\uFFFD$/, '') + '\n[response shortened for transport; this is not the end of the record - ask graph_lookup for a narrower topic]'
}

function run(args, extraEnv) {
  const out = runFde(args, undefined, extraEnv)
  if (out.status !== 0) throw new Error((out.stderr || out.error || 'fde graph failed').trim())
  return out.stdout
}

function cleanText(value, name, max) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name} must be a non-empty string`)
  // Words only: a leading dash must never become a CLI option.
  const text = value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/(^|\s)-+/g, '$1').trim()
  if (!text) throw new Error(`${name} must contain words`)
  if (text.length > max) throw new Error(`${name} is longer than ${max} characters`)
  return text
}

function handleToolCall(name, args) {
  args = args || {}
  const extraEnv = engagementEnv(args)
  switch (name) {
    case 'graph_overview':
      return toolResult(bounded(run(['graph'], extraEnv)))
    case 'graph_gaps':
      return toolResult(bounded(run(['graph', '--gaps'], extraEnv)))
    case 'graph_lookup': {
      const question = cleanText(args.question, 'question', 300)
      const hops = args.hops === undefined ? 1 : args.hops
      if (hops !== 1 && hops !== 2) throw new Error('hops must be 1 or 2')
      return toolResult(bounded(run(['graph', '--about', question, '--hops', String(hops)], extraEnv)))
    }
    case 'graph_export': {
      const format = args.format === undefined ? 'json' : args.format
      if (format !== 'json' && format !== 'mermaid') throw new Error('format must be json or mermaid')
      const text = run(['graph', format === 'json' ? '--json' : '--mermaid'], extraEnv)
      if (Buffer.byteLength(text) <= MAX_TEXT) return toolResult(text)
      // Never return a cut document: give a valid summary and point to lookup.
      if (format === 'mermaid') return toolError('The diagram is larger than this tool returns. Use graph_lookup for one topic, or run fde graph --mermaid locally.')
      const graph = JSON.parse(text)
      return toolResult(JSON.stringify({ engagement: graph.engagement, readOnly: true, tooLarge: true, summary: graph.summary, coverage: graph.coverage, gaps: graph.gaps, note: 'Full graph is larger than this tool returns. Use graph_lookup for one topic or graph_why for one item.' }, null, 2))
    }
    case 'graph_why': {
      const id = cleanText(args.id, 'id', 200)
      const graph = JSON.parse(run(['graph', '--json'], extraEnv))
      const node = graph.nodes.find(n => n.id === id)
      if (!node) return toolError(`NOT IN THE RECORD - no graph item has id "${id}". Use graph_lookup to find ids.`)
      const label = n => (graph.nodes.find(x => x.id === n) || { label: n }).label
      const all = graph.edges.filter(e => e.from === id || e.to === id)
      const links = all.slice(0, 200).map(e => ({
        direction: e.from === id ? 'out' : 'in', relation: e.rel, other: e.from === id ? e.to : e.from,
        otherLabel: label(e.from === id ? e.to : e.from), status: e.status, file: e.file, ...(e.note ? { note: e.note } : {}),
      }))
      const gaps = (graph.gaps || []).filter(g => (g.ids || []).includes(id)).map(g => g.text)
      const words = node.label.replace(/[^\p{L}\p{N} ]+/gu, ' ').trim().split(/\s+/).slice(0, 6).join(' ')
      let excerpt = ''
      const omitted = all.length - links.length
      if (words.length >= 3) {
        const out = runFde(['recall', words, '--max-bytes', '4096'], undefined, extraEnv)
        excerpt = out.status === 0 ? out.stdout : ''
      }
      return toolResult(JSON.stringify({ node, links, ...(omitted ? { linksOmitted: omitted } : {}), gaps, recordExcerpt: excerpt || '(no matching record lines)' }, null, 2))
    }
    default:
      return toolError(`Unknown tool: ${name}`)
  }
}

function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return

  const { id, method, params } = msg

  if (id === undefined && method) return

  if (method === 'initialize') {
    writeMessage({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      },
    })
    return
  }

  if (method === 'tools/list') {
    writeMessage({ jsonrpc: '2.0', id, result: { tools: TOOLS } })
    return
  }

  if (method === 'tools/call') {
    try {
      const result = handleToolCall(params?.name, params?.arguments)
      writeMessage({ jsonrpc: '2.0', id, result })
    } catch (err) {
      writeMessage({
        jsonrpc: '2.0',
        id,
        result: toolError(String(err.message || err)),
      })
    }
    return
  }

  if (method === 'ping') {
    writeMessage({ jsonrpc: '2.0', id, result: {} })
    return
  }

  if (id !== undefined) {
    writeMessage({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    })
  }
}

process.stdin.on('data', (chunk) => {
  readBuffer = Buffer.concat([readBuffer, chunk])
  for (const msg of parseMessages()) handleMessage(msg)
})

process.stdin.resume()
