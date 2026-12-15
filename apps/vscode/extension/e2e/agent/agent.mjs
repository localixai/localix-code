/**
 * A stand-in ACP v2 agent for the twin run's chat (`scripts/e2e-twin.sh`): it speaks to localixd
 * on stdio as an agent does and plays one written turn (`turns.json`) for whatever is asked,
 * calling no model. A turn is its steps: words said or thought, a plan and its progress, files
 * read, searched and edited, a command run. What the turn edits it writes into the session's
 * folder, so the editor and Git see the change as they would an agent's; the run's pictures of
 * the chat come from it, the same every time. A session given the window's tools (the MCP server
 * `localix-code`, or the editor's `vscode`) asks `window` for its `list` as it starts, as an
 * agent would first, and writes the answer to the file its first argument names: the run reads
 * there that the chat's agent reached the window.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'

const script = JSON.parse(readFileSync(new URL('./turns.json', import.meta.url), 'utf8'))
const sessions = new Map()
const told = process.argv[2]
let made = 0

/** How long a new session takes to start: the run pictures a new chat while it starts. */
const STARTING_MS = 4000

const write = (message) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
const update = (sessionId, change) =>
  write({ method: 'session/update', params: { sessionId, update: change } })
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

/** What is open (`window`'s `list`), asked of its MCP server with the session's token, told to
 *  the run's file. */
async function askWindow(server) {
  const headers = Object.fromEntries((server.headers ?? []).map(({ name, value }) => [name, value]))
  const params = { name: 'window', arguments: { action: 'list' } }
  const body = { jsonrpc: '2.0', id: 1, method: 'tools/call', params }
  const accept = 'application/json, text/event-stream'
  const said = await fetch(server.url, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { ...headers, 'content-type': 'application/json', accept },
  })
  const text = said.ok
    ? ((await said.json()).result?.content?.[0]?.text ?? '')
    : `HTTP ${said.status}`
  appendFileSync(told, `${text}\n`)
}

/** One option the session offers, a choice among `choices`. */
const select = (configId, name, currentValue, choices) => ({
  configId,
  name,
  category: configId,
  type: 'select',
  currentValue,
  options: choices,
})

/** The session's options, as every answer that carries them gives them. */
function options(session) {
  return [
    select('model', 'Model', session.model, script.models),
    select('mode', 'Mode', session.mode, script.modes),
  ]
}

/** A patch of one replaced block, no context: what a diff of the edit shows. */
function patch(path, before, find, replace) {
  const start = before.slice(0, before.indexOf(find)).split('\n').length
  const old = find.replace(/\n$/, '').split('\n')
  const now = replace.replace(/\n$/, '').split('\n')
  const head = `@@ -${start},${old.length} +${start},${now.length} @@`
  const lines = [...old.map((line) => `-${line}`), ...now.map((line) => `+${line}`)]
  return [`--- a/${path}`, `+++ b/${path}`, head, ...lines, ''].join('\n')
}

/** Where a step's path is: as given when absolute, else in the session's folder. */
const placeOf = (session, path) => (isAbsolute(path) ? path : join(session.cwd, path))
const lineOf = (step) => (step.line ? { line: step.line } : {})

/** A tool call that runs a moment and then completes with what it said, if anything. */
async function toolCall(at, call, ms, output) {
  update(at.session.id, { sessionUpdate: 'tool_call_update', ...call, status: 'in_progress' })
  await pause(ms)
  const content =
    output === undefined
      ? {}
      : { content: [{ type: 'content', content: { type: 'text', text: output } }] }
  update(at.session.id, {
    sessionUpdate: 'tool_call_update',
    toolCallId: call.toolCallId,
    status: 'completed',
    ...content,
  })
}

/** Each kind of step of the written turn, by the key that names it, as the updates it sends. */
const STEPS = {
  async say(at, step) {
    const messageId = `${at.session.id}-${at.session.turns}-a${++at.ids.said}`
    for (const word of step.say.match(/\S+\s*|\s+/g) ?? []) {
      const content = { type: 'text', text: word }
      update(at.session.id, { sessionUpdate: 'agent_message_chunk', messageId, content })
      await pause(18)
    }
  },
  async read(at, step) {
    const path = placeOf(at.session, step.read)
    const call = {
      toolCallId: `call-${++at.ids.calls}`,
      title: `Read ${step.read}`,
      kind: 'read',
      locations: [{ path, ...lineOf(step) }],
      rawInput: { file_path: path },
    }
    await toolCall(at, call, 220)
  },
  async edit(at, step) {
    const path = placeOf(at.session, step.edit)
    const before = readFileSync(path, 'utf8')
    if (!before.includes(step.find))
      throw new Error(`${step.edit} does not hold the text the turn replaces`)
    writeFileSync(path, before.replace(step.find, step.replace))
    const text = patch(step.edit, before, step.find, step.replace)
    const diff = { type: 'diff', changes: [{ operation: 'modify', path }] }
    update(at.session.id, {
      sessionUpdate: 'tool_call_update',
      toolCallId: `call-${++at.ids.calls}`,
      title: `Edit ${step.edit}`,
      kind: 'edit',
      status: 'completed',
      locations: [{ path, ...lineOf(step) }],
      rawInput: { file_path: path },
      content: [{ ...diff, patch: { format: 'git_patch', text } }],
    })
    await pause(260)
  },
  async run(at, step) {
    const call = { toolCallId: `call-${++at.ids.calls}`, title: step.run, kind: 'execute' }
    await toolCall(at, { ...call, rawInput: { command: step.run } }, 700, step.output)
  },
  async plan(at, step) {
    const entries = step.plan.map(([content, status]) => ({ content, status, priority: 'medium' }))
    const plan = { type: 'items', planId: `${at.session.id}-plan`, entries }
    update(at.session.id, { sessionUpdate: 'plan_update', plan })
    await pause(120)
  },
  async search(at, step) {
    const call = {
      toolCallId: `call-${++at.ids.calls}`,
      title: `Search ${step.search}`,
      kind: 'search',
      rawInput: { pattern: step.search, path: step.in ?? '.' },
    }
    await toolCall(at, call, 260, step.output ?? '')
  },
  async think(at, step) {
    const messageId = `${at.session.id}-${at.session.turns}-t${++at.ids.said}`
    const content = { type: 'text', text: step.think }
    update(at.session.id, { sessionUpdate: 'agent_thought_chunk', messageId, content })
    await pause(160)
  },
  async usage(at, step) {
    update(at.session.id, { sessionUpdate: 'usage_update', ...step.usage })
  },
}

/** Plays one step by the first key of it that names a kind; a step of no kind does nothing. */
async function play(at, step) {
  const kind = Object.keys(STEPS).find((key) => step[key] !== undefined)
  if (kind !== undefined) await STEPS[kind](at, step)
}

async function turn(session, prompt) {
  session.turns += 1
  const messageId = `${session.id}-${session.turns}-u`
  update(session.id, { sessionUpdate: 'user_message', messageId, content: prompt })
  update(session.id, { sessionUpdate: 'state_update', state: 'running' })
  const at = { session, ids: { said: 0, calls: 0 } }
  let stopReason = 'end_turn'
  for (const step of script.turn) {
    if (session.cancelled) {
      stopReason = 'cancelled'
      break
    }
    await play(at, step)
  }
  session.cancelled = false
  update(session.id, { sessionUpdate: 'state_update', state: 'idle', stopReason })
  return messageId
}

/** A new session; it asks the window's tools for what is open, where it was given them. */
function opened(params) {
  const fresh = { id: `demo-${++made}`, cwd: params.cwd, model: script.model, mode: script.mode }
  sessions.set(fresh.id, { ...fresh, turns: 0 })
  const names = ['localix-code', 'vscode']
  const window = (params.mcpServers ?? []).find(
    (server) => server.type === 'http' && names.includes(server.name),
  )
  if (window && told) {
    setImmediate(
      () => void askWindow(window).catch((why) => appendFileSync(told, `failed: ${why}\n`)),
    )
  }
  return { sessionId: fresh.id, configOptions: options(sessions.get(fresh.id)) }
}

/** A prompt: what it was asked is told to the run, and the written turn plays. */
function prompted(params, session) {
  const asked = (params.prompt ?? []).map((part) => part.text ?? '').join(' ')
  if (told) appendFileSync(told, `prompt: ${asked}\n`)
  const messageId = `${session.id}-${session.turns + 1}-u`
  setImmediate(
    () =>
      void turn(session, params.prompt).catch((why) => {
        const error = { code: -32603, message: String(why.message ?? why) }
        update(session.id, {
          sessionUpdate: 'state_update',
          state: 'idle',
          stopReason: 'error',
          error,
        })
      }),
  )
  return { messageId }
}

/** Each method it answers: the result, or null where the session it names is not held. */
const METHODS = {
  initialize: () => ({
    protocolVersion: 2,
    info: script.agent,
    capabilities: { session: { prompt: { embeddedContext: {} }, mcp: { stdio: {}, http: {} } } },
    authMethods: [],
  }),
  'session/new': (params) => opened(params),
  'session/set_config_option': (params, session) => {
    if (!session) return null
    if (params.configId === 'model') session.model = params.value
    if (params.configId === 'mode') session.mode = params.value
    return { configOptions: options(session) }
  },
  'session/prompt': (params, session) => (session ? prompted(params, session) : null),
  'session/list': () => ({ sessions: [] }),
  'session/close': (params) => {
    sessions.delete(params?.sessionId)
    return {}
  },
}

/** The answer to a request, undefined where the method is not offered. */
function answer(method, params) {
  const handle = Object.hasOwn(METHODS, method) ? METHODS[method] : undefined
  return handle?.(params, sessions.get(params?.sessionId))
}

/** The reply to request `message`, as its answer says. */
function reply(message, result) {
  if (result === undefined) {
    const error = { code: -32601, message: `${message.method} is not offered` }
    write({ id: message.id, error })
  } else if (result === null) {
    write({ id: message.id, error: { code: -32002, message: 'no such session' } })
  } else {
    write({ id: message.id, result })
  }
}

createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return
  const message = JSON.parse(line)
  if (message.id === undefined) {
    const session = sessions.get(message.params?.sessionId)
    if (message.method === 'session/cancel' && session) session.cancelled = true
    return
  }
  const result = answer(message.method, message.params)
  // A session starts after a moment, as a real agent's does.
  if (message.method === 'session/new') setTimeout(() => reply(message, result), STARTING_MS)
  else reply(message, result)
})
