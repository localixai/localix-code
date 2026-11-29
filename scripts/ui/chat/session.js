//! The chat owns session transitions and projects ACP events to a React-independent snapshot.
import { createRpc } from './rpc'
import { countTokens, createTranscript } from './transcript'

const empty = () => ({
  folder: '', session: null, sessions: [], linked: false, busy: false, switching: false,
  unsent: true, title: 'New Chat', entries: [], asks: [], status: null, started: 0, configuring: false,
  options: [], commands: [], context: null, totals: null, icons: {}, focus: 0, thread: 0, toast: null,
  harnesses: [], usage: {},
})

export function createChat({ send, relink, install }) {
  let state = empty()
  let epoch = 0
  let listRequest = 0
  let listChanges = 0
  let turnRetry = null
  const known = new Set()
  const listeners = new Set()
  const patch = (data) => {
    state = { ...state, ...data }
    for (const listener of listeners) listener()
  }
  const transcript = createTranscript(() => state.entries, (entries) => patch({ entries }))
  const rpc = createRpc(send, asked, notified)
  const available = () => state.linked && !state.busy && !state.switching && !state.configuring
  const current = (link, session) => link === epoch && state.session === session
  const clear = () => {
    transcript.clear()
    known.clear()
    turnRetry = null
    patch({ entries: [], asks: [], options: [], commands: [], context: null, totals: null, toast: null,
      thread: state.thread + 1 })
  }
  const focus = () => patch({ focus: state.focus + 1 })
  const connect = () => {
    patch({ status: { icon: 'plug', tone: 'calm', words: 'Connecting to localixd…' } })
    relink()
  }
  function status(words, detail, { tone = 'bad', icon = 'warn', code, actions = [] } = {}) {
    patch({ status: { words, detail, tone, icon, code, actions } })
  }
  const retry = (fn, label = 'Retry') => [label, 'retry', fn]

  async function list() {
    const link = epoch
    const request = ++listRequest
    const changes = listChanges
    try {
      const result = await rpc.call('session/list', { cwd: state.folder })
      if (link === epoch && request === listRequest && changes === listChanges) {
        patch({ sessions: result?.sessions || [] })
      }
    } catch { /* Keep the last known list if its refresh fails. */ }
  }
  function changed({ session, op } = {}) {
    if (!session || session.cwd !== state.folder) return
    listChanges++
    const sessions = state.sessions.filter((item) => item.sessionId !== session.sessionId)
    if (op !== 'deleted') sessions.push(session)
    sessions.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    patch({ sessions, ...(session.sessionId === state.session && session.title
      ? { title: session.title } : {}) })
  }
  async function make(link) {
    const result = await rpc.call('session/new', { cwd: state.folder, mcpServers: [] })
    if (link !== epoch) return
    patch({ session: result.sessionId, options: result.configOptions || [] })
  }
  async function fresh() {
    if (!available()) return
    const link = epoch
    patch({ switching: true, session: null, unsent: true, status: null, title: 'New Chat' })
    clear()
    try { await make(link) }
    catch (error) {
      if (link === epoch) status('No agent could start.', error.message, { actions: [retry(fresh)] })
    } finally {
      if (link === epoch) { patch({ switching: false }); focus() }
    }
  }
  async function open(session, title) {
    if (!available() || session === state.session) return
    const link = epoch
    patch({ switching: true, session, unsent: false, status: null, title: title || 'Chat' })
    clear()
    try {
      const result = await rpc.call('session/load', { sessionId: session, cwd: state.folder, mcpServers: [] })
      if (current(link, session)) patch({ options: result?.configOptions || [] })
    } catch (error) {
      if (current(link, session)) transcript.ended('This chat did not open', error.message)
    } finally {
      if (current(link, session)) { transcript.settle(); patch({ switching: false }); focus() }
    }
  }
  async function choose(configId, value) {
    const session = state.session
    if (!session || !available()) return
    const link = epoch
    patch({ configuring: true })
    try {
      const result = await rpc.call('session/set_config_option', { sessionId: session, configId, value })
      if (current(link, session) && result?.configOptions) {
        patch({ options: result.configOptions })
        return result.configOptions.some((option) => option.id === configId && option.currentValue === value)
      }
    } catch (error) {
      if (current(link, session)) patch({ toast: { label: 'The setting did not change.', detail: error.message } })
    } finally {
      if (current(link, session)) patch({ configuring: false })
    }
  }
  function blocks(text) {
    const result = [{ type: 'text', text }]
    const seen = new Set()
    for (const match of text.matchAll(/(^|\s)@(\S+)/g)) {
      const path = match[2]
      if (!known.has(path) || seen.has(path)) continue
      seen.add(path)
      const file = `${state.folder.replace(/\/$/, '')}/${path}`
      result.push({ type: 'resource_link', uri: `file://${file.split('/').map(encodeURIComponent).join('/')}`,
        name: path.split('/').at(-1) })
    }
    return result
  }
  function ended(label, detail, text) {
    turnRetry = text ? () => prompt(text) : null
    transcript.ended(label, detail, turnRetry)
  }
  async function prompt(text) {
    if (!available() || !text.trim()) return
    const link = epoch
    turnRetry = null
    patch({ busy: true, started: Date.now(), toast: null })
    transcript.turn(text)
    try {
      if (!state.session) await make(link)
      if (link !== epoch) return
      patch({ unsent: false })
      const result = await rpc.call('session/prompt', { sessionId: state.session, prompt: blocks(text) })
      if (link !== epoch) return
      transcript.settle()
      patch({ totals: countTokens(state.totals, result?.usage) })
      const reason = result?.stopReason
      if (reason === 'cancelled') ended('Stopped')
      if (reason === 'max_tokens' || reason === 'max_turn_requests') ended('The reply reached its limit', '', text)
      if (reason === 'refusal') ended('The agent declined to answer', '', text)
    } catch (error) {
      if (link === epoch) ended('The reply did not finish', error.message, text)
    } finally {
      if (link === epoch) { patch({ busy: false }); list() }
    }
  }
  function answer(id, outcome) {
    if (!state.asks.some((ask) => ask.id === id)) return
    patch({ asks: state.asks.filter((ask) => ask.id !== id) })
    rpc.send({ id, result: { outcome } })
  }
  function stop() {
    if (!state.linked || !state.session || !state.busy) return
    rpc.send({ method: 'session/cancel', params: { sessionId: state.session } })
    for (const ask of state.asks) answer(ask.id, { outcome: 'cancelled' })
  }
  function asked(id, method, params) {
    if (method !== 'session/request_permission') {
      return rpc.send({ id, error: { code: -32601, message: `the chat does not offer ${method}` } })
    }
    if (!state.linked || (params.sessionId && params.sessionId !== state.session)) {
      return rpc.send({ id, result: { outcome: { outcome: 'cancelled' } } })
    }
    if (params.toolCall) transcript.tool(params.toolCall)
    patch({ asks: [...state.asks, { ...params, id }] })
  }
  function notified(method, params) {
    if (method === '_ai.localix/usage/changed') return keepUsage(params)
    if (method === '_ai.localix/sessions/changed') return changed(params)
    if (method === '_ai.localix/sessions/pending') return list()
    if (method !== 'session/update' || !state.session || params?.sessionId !== state.session) return
    const u = params.update || {}
    switch (u.sessionUpdate) {
      case 'user_message_chunk': return state.busy ? undefined : transcript.stream('you', u.content)
      case 'agent_message_chunk': return transcript.stream('say', u.content)
      case 'agent_thought_chunk': return transcript.stream('think', u.content)
      case 'tool_call':
      case 'tool_call_update': return transcript.tool(u)
      case 'plan': return transcript.plan(u.entries)
      case 'config_option_update': return patch({ options: u.configOptions || [] })
      case 'usage_update': return patch({ context: u })
      case 'available_commands_update': return patch({ commands: u.availableCommands || [] })
      case 'session_info_update': if (u.title) patch({ title: u.title }); break
    }
  }
  function disconnect(detail) {
    epoch++
    rpc.disconnect(detail)
    transcript.settle()
    patch({ linked: false, busy: false, switching: false, configuring: false, asks: [], options: [], usage: {} })
  }
  function keepUsage(result) {
    if (!Array.isArray(result?.usage)) return
    const usage = { ...state.usage }
    for (const reading of result.usage) {
      if (typeof reading.harness !== 'string' || !Array.isArray(reading.windows)) continue
      if (!usage[reading.harness] || reading.checkedAt >= usage[reading.harness].checkedAt) usage[reading.harness] = reading
    }
    patch({ usage })
  }
  async function readUsage(method) {
    const link = epoch
    try {
      const result = await rpc.call(`_ai.localix/usage/${method}`, {})
      if (link === epoch) keepUsage(result)
    } catch { /* Older daemons may not expose provider usage. */ }
  }
  async function begun({ folder, version }) {
    disconnect('the link began again')
    const link = epoch
    clear()
    patch({ folder, title: 'New Chat', session: null, sessions: [], icons: {}, harnesses: [], status: null })
    try {
      const result = await rpc.call('initialize', {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false,
          _meta: { 'ai.localix/protocol': 4 } },
        clientInfo: { name: 'llxterm', title: 'Localix Terminal', version },
      })
      if (link !== epoch) return
      const harnesses = result?._meta?.['ai.localix/daemon']?.harnesses || []
      patch({ linked: true, harnesses, icons: Object.fromEntries(harnesses.map((h) => [h.id, h.icon])) })
      list()
      await fresh()
      if (link === epoch && harnesses.length) {
        void readUsage('watch')
        void readUsage('list')
      }
    } catch (error) {
      if (link === epoch) status('localixd did not answer.', error.message, { actions: [retry(connect)] })
    }
  }
  return {
    snapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    async search(query) {
      const link = epoch
      const result = await rpc.call('_ai.localix/files/search', { root: state.folder, query, limit: 30 })
      return link === epoch ? result?.matches || [] : []
    },
    remember: (path) => known.add(path),
    fresh, open, choose, prompt, stop, answer,
    refreshUsage: () => readUsage('refresh'),
    dismissToast: () => patch({ toast: null }),
    retry: (fn) => { if (fn && fn === turnRetry) fn() },
    frame(name, data) {
      switch (name) {
        case 'begun': return begun(data)
        case 'recv': return rpc.receive(data)
        case 'closed':
          disconnect('localixd stopped')
          return status('localixd stopped.', 'Your chats are kept; connect again to go on.',
            { tone: 'warn', icon: 'plug', actions: [retry(connect, 'Reconnect')] })
        case 'failed':
          disconnect('localixd did not start')
          return data.missing
            ? status('Chats reach your agents through', 'and it is not installed here.', {
              tone: 'warn', icon: 'plug', code: 'localixd',
              actions: [['Install', null, install], retry(connect, 'Check Again')],
            })
            : status('localixd did not start.', data.why, { actions: [retry(connect)] })
      }
    },
  }
}
