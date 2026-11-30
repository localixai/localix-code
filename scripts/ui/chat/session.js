//! The chat owns session transitions and projects ACP events to a React-independent snapshot.
//! A prompt is the person's words and the refs attached to them (`prompt-blocks.js`); what the
//! host tells the page besides localixd's messages is the context's (`context.js`).
import { createRpc } from './rpc'
import { countTokens, createTranscript, mergeUsage } from './transcript'
import { createQueue } from './queue'
import { createSubagents } from './subagents'
import { contextState, createContext } from './context'
import { createAgentsReady } from './agents-ready'
import { createSessionList } from './session-list'
import { createChoose } from './choose'
import { createTerminals } from './terminals'
import { clientCapabilities } from './capabilities'
import { STATE, keepState } from './background'

const empty = () => ({
  folder: '', session: null, sessions: [], linked: false, busy: false, switching: false,
  unsent: true, title: 'New Chat', entries: [], asks: [], status: null, started: 0, configuring: false, pending: null,
  options: [], commands: [], context: null, totals: null, icons: {}, focus: 0, thread: 0, toast: null,
  harnesses: [], preparing: null, usage: {}, queue: [], paused: false, stopping: false, turn: null, subs: {}, states: {}, viewing: null, activity: null, ...contextState(),
})

// Listeners hear of changes once per frame: a streamed reply arrives in many small frames, and
// the page draws what they add up to, not each one. The snapshot itself is always current.
const nextFrame = (run) => typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : setTimeout(run, 16)

export function createChat({ send, relink }) {
  let state = empty()
  let epoch = 0
  let newestLink = 0
  let turnRetry = null
  const listeners = new Set()
  let drawing = false
  const tell = () => {
    drawing = false
    for (const listener of listeners) listener()
  }
  const patch = (data) => {
    state = { ...state, ...data }
    if (!drawing && listeners.size) { drawing = true; nextFrame(tell) }
  }
  const transcript = createTranscript(() => state.entries, (entries) => patch({ entries }))
  const subagents = createSubagents(() => state.subs, (subs) => patch({ subs }))
  const terminals = createTerminals()
  const rpc = createRpc(send, asked, notified)
  const available = () => state.linked && !state.busy && !state.switching && !state.configuring
  const queue = createQueue({ read: () => state, patch, ready: available, send: (message) => prompt(message) })
  const context = createContext({ read: () => state, patch, send })
  const { list, changed } = createSessionList({ call: rpc.call, read: () => state, patch, link: () => epoch,
    settle: () => transcript.settle() })
  const agents = createAgentsReady({ call: rpc.call, read: () => state, patch, start: () => fresh() })
  const current = (link, session) => link === epoch && state.session === session
  const clear = () => {
    transcript.clear()
    subagents.clear()
    terminals.clear()
    queue.clear()
    turnRetry = null
    patch({ entries: [], subs: {}, states: {}, viewing: null, activity: null, asks: [], options: [], commands: [], context: null, totals: null, turn: null, toast: null,
      thread: state.thread + 1 })
  }
  const focus = () => patch({ focus: state.focus + 1 })
  const connect = () => {
    patch({ status: { icon: 'plug', tone: 'calm', words: 'Connecting to localixd…' } })
    relink()
  }
  function status(words, detail, { tone = 'bad', icon = 'warn', code, command, actions = [] } = {}) {
    patch({ status: { words, detail, tone, icon, code, command, actions } })
  }
  const retry = (fn, label = 'Retry') => [label, 'retry', fn]

  // The chat the tab shows, kept with it (none: a new one not sent yet): the tab opens on it again
  // after a reload or a restart.
  const keep = (session) => send({ llx: 'keep', session: session || null })

  async function make(link) {
    const result = await rpc.call('session/new', { cwd: state.folder, mcpServers: [] })
    if (link !== epoch) return
    patch({ session: result.sessionId, options: result.configOptions || [] })
  }
  async function fresh() {
    if (!available()) return
    // A new chat not sent to yet is the new chat: another would be one more empty one.
    if (state.session && state.unsent && !state.switching && !state.entries.length) return focus()
    keep(null)
    const link = epoch
    patch({ switching: true, session: null, unsent: true, status: null, title: 'New Chat' })
    clear()
    try { await make(link) }
    catch (error) {
      if (link === epoch && !agents.waits()) status('No agent could start.', error.message, { actions: [retry(fresh)] })
    } finally {
      if (link === epoch) { patch({ switching: false }); focus() }
    }
  }
  // Opens chat `session`; whether it opened. `kept`: the chat the tab kept, opened as the tab
  // comes back, which is left for a new chat if it no longer opens (it was deleted).
  async function open(session, title, { kept = false } = {}) {
    if (!available() || session === state.session) return false
    const link = epoch
    const named = title || state.sessions.find((s) => s.sessionId === session)?.title
    patch({ switching: true, session, unsent: false, status: null, title: named || 'Chat' })
    clear()
    let opened = false
    try {
      const result = await rpc.call('session/load', { sessionId: session, cwd: state.folder, mcpServers: [] })
      if (current(link, session)) {
        patch({ options: result?.configOptions || [] })
        keep(session)
        opened = true
      }
    } catch (error) {
      if (current(link, session) && !kept) transcript.ended('This chat did not open', error.message)
    } finally {
      if (current(link, session) && (opened || !kept)) { transcript.settle(); patch({ switching: false }); focus() }
    }
    if (kept && !opened && current(link, session)) {
      patch({ switching: false })
      await fresh()
    }
    return opened
  }
  const choose = createChoose({ call: rpc.call, read: () => state, patch, available, link: () => epoch, current })
  function ended(label, detail, message) {
    turnRetry = message ? () => prompt(message) : null
    transcript.ended(label, detail, turnRetry)
    queue.pause()
  }
  // A message is its words and its refs; a string is words alone.
  async function prompt(message) {
    const { text = '', refs = [] } = typeof message === 'string' ? { text: message } : message
    if (!available() || (!text.trim() && !refs.length)) return
    const link = epoch
    turnRetry = null
    patch({ busy: true, started: Date.now(), toast: null })
    transcript.turn(text, refs)
    try {
      if (!state.session) await make(link)
      if (link !== epoch) return
      if (state.unsent) keep(state.session)
      patch({ unsent: false })
      // The sources attached are read now, so the agent has what they hold as the message goes;
      // a message with none goes at once.
      const pending = context.blocks(text, refs)
      const blocks = Array.isArray(pending) ? pending : await pending
      if (link !== epoch) return
      const result = await rpc.call('session/prompt', { sessionId: state.session, prompt: blocks })
      if (link !== epoch) return
      transcript.settle()
      patch({ totals: countTokens(state.totals, result?.usage), turn: result?.usage ? countTokens(null, result.usage) : state.turn })
      const reason = result?.stopReason
      if (reason === 'cancelled') ended('Stopped')
      if (reason === 'max_tokens' || reason === 'max_turn_requests') ended('The reply reached its limit', '', { text, refs })
      if (reason === 'refusal') ended('The agent declined to answer', '', { text, refs })
    } catch (error) {
      if (link === epoch) ended('The reply did not finish', error.message, { text, refs })
    } finally {
      if (link === epoch) { patch({ busy: false, stopping: false }); list(); queue.next() }
    }
  }
  function answer(id, outcome) {
    if (!state.asks.some((ask) => ask.id === id)) return
    patch({ asks: state.asks.filter((ask) => ask.id !== id) })
    rpc.send({ id, result: { outcome } })
  }
  function cancel() {
    if (!state.linked || !state.session || !state.busy || state.stopping) return
    patch({ stopping: true })
    rpc.send({ method: 'session/cancel', params: { sessionId: state.session } })
    for (const ask of state.asks) answer(ask.id, { outcome: 'cancelled' })
  }
  function stop() {
    queue.pause()
    cancel()
  }
  function sendNow(id) {
    queue.rush(id)
    if (state.busy) cancel()
    else queue.next()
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
    // A turn over, the chat's or a subagent's, leaves nothing being written.
    if (method === STATE && params?.state === 'idle') params.sessionId === state.session ? !state.busy && transcript.settle() : subagents.settle(params.sessionId)
    if (method === STATE) return patch({ states: keepState(state.states, params) })
    if (agents.heard(method, params) || terminals.heard(method, params)) return
    if (method !== 'session/update' || !state.session) return
    const u = params.update || {}
    if (params?.sessionId !== state.session) return void subagents.own(params?.sessionId, u)
    const said = subagents.native(u)
    if (said) { if (said.launched) transcript.began(said.launched); return }
    // What a subagent made goes to its own transcript (subagents.js); the rest is the chat's.
    const owner = subagents.route(u)
    const into = owner ? subagents.transcriptOf(owner) : transcript
    switch (u.sessionUpdate) {
      case 'user_message_chunk': return state.busy || owner ? undefined : transcript.stream('you', u.content)
      case 'agent_message_chunk': return into.stream('say', u.content)
      case 'agent_thought_chunk': return into.stream('think', u.content)
      case 'tool_call':
      case 'tool_call_update': return into.tool(u)
      case 'plan': return into.plan(u.entries)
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
    queue.pause()
    patch({ linked: false, busy: false, stopping: false, switching: false, configuring: false, asks: [],
      options: [], usage: {} })
  }
  function keepUsage(result) {
    if (Array.isArray(result?.usage)) patch({ usage: mergeUsage(state.usage, result.usage) })
  }
  async function readUsage(method) {
    const link = epoch
    try {
      const result = await rpc.call(`_ai.localix/usage/${method}`, {})
      if (link === epoch) keepUsage(result)
    } catch { /* Older daemons may not expose provider usage. */ }
  }
  // A link begins: the first, or one in place of a link that ended on purpose (`again`: localixd's
  // shared daemon retired after an update), which opens the chat that was open.
  // Else it opens on the chat its tab kept (`kept`: the one it showed before a reload or a
  // restart), and only a tab with none begins a new one.
  async function begun({ folder, version, again, kept }) {
    const had = again && state.session && !state.unsent ? { session: state.session, title: state.title }
      : kept ? { session: kept, title: null, kept: true } : null
    disconnect('the link began again')
    const link = epoch
    clear()
    context.clear()
    patch({ folder, title: 'New Chat', session: null, sessions: [], icons: {}, harnesses: [], status: null })
    try {
      const result = await rpc.call('initialize', {
        protocolVersion: 1,
        clientCapabilities,
        clientInfo: { name: 'llxcode', title: 'Localix Code', version },
      })
      if (link !== epoch) return
      const harnesses = result?._meta?.['ai.localix/daemon']?.harnesses || []
      patch({ linked: true, harnesses, icons: Object.fromEntries(harnesses.map((h) => [h.id, h.icon])) })
      list()
      void agents.read(harnesses)
      await (had ? open(had.session, had.title, { kept: had.kept }) : fresh())
      if (link === epoch && harnesses.length) {
        void readUsage('watch')
        void readUsage('list')
      }
    } catch (error) {
      if (link === epoch) status('localixd did not answer.', error.message, { actions: [retry(connect)] })
    }
  }
  // One frame from the host, `A(name, data, link)`. The tab numbers its links in the order they
  // began: what an older one says late is dropped. One read's messages come as one `batch`.
  function frame(name, data, link) {
    if (link !== undefined) {
      if (link < newestLink) return
      newestLink = link
    }
    if (context.frame(name, data)) return
    switch (name) {
      case 'begun': return begun(data)
      case 'recv': return rpc.receive(data)
      case 'batch':
        for (const value of data) rpc.receive(value)
        return
      case 'closed':
        disconnect('localixd stopped')
        return status(`localixd stopped${data?.crashed ? ' unexpectedly' : ''}.`, 'Your chats are kept; connect again to go on.',
          { tone: 'warn', icon: 'plug', actions: [retry(connect, 'Reconnect')] })
      // localixd was nowhere, so the host installs it before this link begins.
      case 'installing':
        return patch({ status: { icon: 'plug', tone: 'calm',
          words: data?.version ? `Installing localixd ${data.version}…` : 'Installing localixd…' } })
      case 'failed':
        disconnect('localixd did not start')
        return data.missing
          ? status('localixd could not be installed.', data.why, {
            tone: 'warn', icon: 'plug', command: data.command, actions: [retry(connect)],
          })
          : status('localixd did not start.', data.why, { actions: [retry(connect)] })
    }
  }
  /** The session folder's files, by `_ai.localix/files/<method>`; nothing once the chat moved on. */
  async function files(method, params, field) {
    const link = epoch
    const result = await rpc.call(`_ai.localix/files/${method}`, { root: state.folder, ...params })
    return link === epoch ? result?.[field] || [] : []
  }
  return {
    snapshot: () => state,
    terminals,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    search: (query) => files('search', { query, limit: 30 }, 'matches'),
    /** A folder's entries (a path from the session's folder; '' its root), folders first. */
    list: (path) => files('list', path ? { path } : {}, 'entries'),
    ...context,
    fresh, open, choose, prompt, stop, answer, sendNow,
    mergeQueue: () => queue.merge(),
    /** Stops subagent `id`'s work, when it offers that; the chat's own turn goes on. */
    stopSubagent: (id) => state.subs[id]?.stoppable && rpc.send({ method: 'session/cancel', params: { sessionId: id } }),
    /** Shows subagent `id`'s own work in place of the chat, or the chat again with null. */
    view: (id) => patch({ viewing: id && state.subs[id] ? id : null, activity: null }),
    /** Shows chain `id`'s steps in place of the chat (Activity), or the chat again with null. */
    openActivity: (id) => patch({ activity: id || null }),
    enqueue: (text, refs = []) => { if (text.trim() || refs.length) queue.add({ text, refs }) },
    unqueue: queue.take,
    resume: queue.resume,
    refreshUsage: () => readUsage('refresh'),
    dismissToast: () => patch({ toast: null }),
    retry: (fn) => { if (fn && fn === turnRetry) fn() },
    frame,
  }
}
