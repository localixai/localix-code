//! A stand-in ACP v2 agent for the end-to-end run's chat: it speaks to localixd on stdio as an
//! agent does and plays one written turn (`turns.json`) for whatever is asked, calling no model.
//! A turn is its steps: words said or thought, a plan and its progress, files read, searched and
//! edited, a command run. What the turn edits it writes into the session's folder, so the editor
//! and Git see the change as they would an agent's. The run's pictures of the chat come from it, the same every time.
//! A session given the window's tools (the MCP server `localix-code`) asks `window` for its `list` as it
//! starts, as an agent would first, and writes the answer to the file its first argument names:
//! the run reads there that the chat's agent reached the window.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'

const script = JSON.parse(readFileSync(new URL('./turns.json', import.meta.url), 'utf8'))
const sessions = new Map()
let made = 0

/** What is open (`window`'s `list`), asked of its MCP server with the token the session was given, written to
 *  the run's file. */
async function askWindow(server) {
  const headers = Object.fromEntries((server.headers ?? []).map(({ name, value }) => [name, value]))
  const body = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'window', arguments: { action: 'list' } } }
  const said = await fetch(server.url, { method: 'POST', body: JSON.stringify(body),
    headers: { ...headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream' } })
  const text = said.ok ? (await said.json()).result?.content?.[0]?.text ?? '' : `HTTP ${said.status}`
  appendFileSync(process.argv[2], `${text}\n`)
}

const write = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
const update = (sessionId, change) => write({ method: 'session/update', params: { sessionId, update: change } })
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
/** How long a new session takes to start. */
const STARTING_MS = 4000

/** The session's options, as every answer that carries them gives them. */
function options(session) {
  return [
    { configId: 'model', name: 'Model', category: 'model', type: 'select', currentValue: session.model, options: script.models },
    { configId: 'mode', name: 'Mode', category: 'mode', type: 'select', currentValue: session.mode, options: script.modes },
  ]
}

/** A patch of one replaced block, no context: what a diff of the edit shows. */
function patch(path, before, find, replace) {
  const start = before.slice(0, before.indexOf(find)).split('\n').length
  const old = find.replace(/\n$/, '').split('\n')
  const now = replace.replace(/\n$/, '').split('\n')
  return [`--- a/${path}`, `+++ b/${path}`, `@@ -${start},${old.length} +${start},${now.length} @@`,
    ...old.map((line) => `-${line}`), ...now.map((line) => `+${line}`), ''].join('\n')
}

/** Each step of the written turn, as the updates an agent sends for it. */
async function play(session, step, ids) {
  const id = session.id
  const at = (path) => (isAbsolute(path) ? path : join(session.cwd, path))
  if (step.say !== undefined) {
    const messageId = `${id}-${session.turns}-a${++ids.said}`
    for (const word of step.say.match(/\S+\s*|\s+/g) ?? []) {
      update(id, { sessionUpdate: 'agent_message_chunk', messageId, content: { type: 'text', text: word } })
      await pause(18)
    }
  } else if (step.read) {
    const call = { toolCallId: `call-${++ids.calls}`, title: `Read ${step.read}`, kind: 'read',
      locations: [{ path: at(step.read), ...(step.line ? { line: step.line } : {}) }], rawInput: { file_path: at(step.read) } }
    update(id, { sessionUpdate: 'tool_call_update', ...call, status: 'in_progress' })
    await pause(220)
    update(id, { sessionUpdate: 'tool_call_update', toolCallId: call.toolCallId, status: 'completed' })
  } else if (step.edit) {
    const path = at(step.edit)
    const before = readFileSync(path, 'utf8')
    if (!before.includes(step.find)) throw new Error(`${step.edit} does not hold the text the turn replaces`)
    writeFileSync(path, before.replace(step.find, step.replace))
    update(id, { sessionUpdate: 'tool_call_update', toolCallId: `call-${++ids.calls}`, title: `Edit ${step.edit}`,
      kind: 'edit', status: 'completed', locations: [{ path, ...(step.line ? { line: step.line } : {}) }],
      rawInput: { file_path: path },
      content: [{ type: 'diff', changes: [{ operation: 'modify', path }],
        patch: { format: 'git_patch', text: patch(step.edit, before, step.find, step.replace) } }] })
    await pause(260)
  } else if (step.run) {
    const toolCallId = `call-${++ids.calls}`
    update(id, { sessionUpdate: 'tool_call_update', toolCallId, title: step.run, kind: 'execute',
      status: 'in_progress', rawInput: { command: step.run } })
    await pause(700)
    update(id, { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: step.output } }] })
  } else if (step.plan) {
    update(id, { sessionUpdate: 'plan_update', plan: { type: 'items', planId: `${id}-plan`,
      entries: step.plan.map(([content, status]) => ({ content, status, priority: 'medium' })) } })
    await pause(120)
  } else if (step.search) {
    const toolCallId = `call-${++ids.calls}`
    update(id, { sessionUpdate: 'tool_call_update', toolCallId, title: `Search ${step.search}`, kind: 'search',
      status: 'in_progress', rawInput: { pattern: step.search, path: step.in ?? '.' } })
    await pause(260)
    update(id, { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: step.output ?? '' } }] })
  } else if (step.think !== undefined) {
    const messageId = `${id}-${session.turns}-t${++ids.said}`
    update(id, { sessionUpdate: 'agent_thought_chunk', messageId, content: { type: 'text', text: step.think } })
    await pause(160)
  } else if (step.usage) {
    update(id, { sessionUpdate: 'usage_update', ...step.usage })
  }
}

async function turn(session, prompt) {
  session.turns += 1
  const messageId = `${session.id}-${session.turns}-u`
  update(session.id, { sessionUpdate: 'user_message', messageId, content: prompt })
  update(session.id, { sessionUpdate: 'state_update', state: 'running' })
  const ids = { said: 0, calls: 0 }
  let stopReason = 'end_turn'
  for (const step of script.turn) {
    if (session.cancelled) { stopReason = 'cancelled'; break }
    await play(session, step, ids)
  }
  session.cancelled = false
  update(session.id, { sessionUpdate: 'state_update', state: 'idle', stopReason })
  return messageId
}

function answer(method, params) {
  const session = sessions.get(params?.sessionId)
  switch (method) {
    case 'initialize':
      return { protocolVersion: 2, info: script.agent,
        capabilities: { session: { prompt: { embeddedContext: {} }, mcp: { stdio: {}, http: {} } } }, authMethods: [] }
    case 'session/new': {
      const fresh = { id: `demo-${++made}`, cwd: params.cwd, model: script.model, mode: script.mode, turns: 0 }
      sessions.set(fresh.id, fresh)
      // The window's tools: the app's server, or the editor's in VS Code, which serves the same tool.
      const window = (params.mcpServers ?? []).find((server) => server.type === 'http' && ['localix-code', 'vscode'].includes(server.name))
      if (window && process.argv[2]) setImmediate(() => askWindow(window).catch((why) => appendFileSync(process.argv[2], `failed: ${why}\n`)))
      return { sessionId: fresh.id, configOptions: options(fresh) }
    }
    case 'session/set_config_option':
      if (!session) return null
      if (params.configId === 'model') session.model = params.value
      if (params.configId === 'mode') session.mode = params.value
      return { configOptions: options(session) }
    case 'session/prompt': {
      if (!session) return null
      // What it was asked, for the run to check (a card's first message among it).
      const asked = (params.prompt ?? []).map((part) => part.text ?? '').join(' ')
      if (process.argv[2]) appendFileSync(process.argv[2], `prompt: ${asked}\n`)
      const messageId = `${session.id}-${session.turns + 1}-u`
      setImmediate(() => turn(session, params.prompt).catch((why) => {
        update(session.id, { sessionUpdate: 'state_update', state: 'idle', stopReason: 'error',
          error: { code: -32603, message: String(why.message ?? why) } })
      }))
      return { messageId }
    }
    case 'session/list':
      return { sessions: [] }
    case 'session/close':
      sessions.delete(params?.sessionId)
      return {}
    default:
      return undefined
  }
}

createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return
  const message = JSON.parse(line)
  if (message.id === undefined) {
    if (message.method === 'session/cancel') {
      const session = sessions.get(message.params?.sessionId)
      if (session) session.cancelled = true
    }
    return
  }
  const result = answer(message.method, message.params)
  const reply = () => {
    if (result === undefined) write({ id: message.id, error: { code: -32601, message: `${message.method} is not offered` } })
    else if (result === null) write({ id: message.id, error: { code: -32002, message: 'no such session' } })
    else write({ id: message.id, result })
  }
  // A session starts after a moment, as a real agent's does: the run pictures a new chat while
  // it starts.
  if (message.method === 'session/new') setTimeout(reply, STARTING_MS)
  else reply()
})
