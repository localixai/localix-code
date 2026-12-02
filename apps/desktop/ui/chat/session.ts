//! The chat owns session transitions and projects ACP events to a React-independent snapshot.
//! Each link is one typed connection to localixd (`link.ts`: the SDK's `connect` over the tab's
//! pipe, ACP v2 and the daemon's extension); `updates.ts` routes what it tells, `asks.ts` holds
//! the agent's questions, `turns.ts` waits for a turn's end. A prompt is the person's words and the
//! refs attached to them (`prompt-blocks.ts`); what the host tells the page besides localixd's
//! messages is the context's (`context.ts`).
import type {
  ClientNotificationHandlers,
  ContentBlock,
  Connection,
  RequestPermissionOutcome,
  RpcId,
} from '@localix-ai/localixd-sdk'
import { createAgentsReady } from './agents-ready'
import { createAsks } from './asks'
import { empty, nextFrame, type Action, type Message, type Status } from './chat-state'
import { createChoose } from './choose'
import { createContext } from './context'
import { createDaemon } from './daemon'
import { errorDetail } from './errors'
import { errorText, isBegun, linkFrame, open as openLink, pipe, type Begun, type Pipe } from './link'
import { optionsOf } from './protocol'
import { createQueue, type Queued } from './queue'
import { createSessionList } from './session-list'
import { createSubagents } from './subagents'
import { createTerminals } from './terminals'
import { countTokens, createTranscript, type Entry } from './transcript'
import { createTurns } from './turns'
import { createUpdates } from './updates'

interface Given {
  /** The page's own asks of the window (a JSON object with an `llx` field). */
  readonly send: (action: object) => void
  /** One message's JSON text to localixd, through the tab's pipe. */
  readonly wire: (text: string) => void
  /** Asks the window for a new link. */
  readonly relink: () => void
}

export function createChat({ send, wire, relink }: Given) {
  let state = empty()
  let epoch = 0
  let newestLink = 0
  let turnRetry: (() => unknown) | null = null
  let line: Pipe | null = null
  let link: Connection | null = null
  const listeners = new Set<() => void>()
  let drawing = false
  const tell = () => {
    drawing = false
    for (const listener of listeners) listener()
  }
  const patch = (data: object) => {
    state = { ...state, ...data }
    if (!drawing && listeners.size) { drawing = true; nextFrame(tell) }
  }
  const read = () => state
  const acp = () => link?.acp ?? null
  const localix = () => link?.localix ?? null
  /** Plain ACP on the link this chat began on; a link that ended has none. */
  const linked = () => {
    if (!link) throw new Error('localixd is not linked')
    return link.acp
  }
  const transcript = createTranscript(() => state.entries, (entries) => patch({ entries }))
  const subagents = createSubagents(() => state.subs, (subs) => patch({ subs }))
  const terminals = createTerminals()
  const turns = createTurns()
  const asks = createAsks({ read, patch, tool: (ask) => transcript.tool(ask.toolCall) })
  const updates = createUpdates({ read, patch, transcript, subagents, terminals, turns })
  const available = () => state.linked && !state.busy && !state.switching && !state.configuring
  const queue = createQueue({ read, patch, ready: available, send: (message: Message) => prompt(message) })
  const context = createContext({ read, patch, send })
  const { list, changed } = createSessionList({ acp, read, patch, link: () => epoch,
    settle: () => transcript.settle() })
  const agents = createAgentsReady({ localix, read, patch, start: () => fresh() })
  const daemon = createDaemon({ localix, read, patch, link: () => epoch })
  const current = (at: number, session: string) => at === epoch && state.session === session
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
  function status(words: string, detail: string, { tone = 'bad', icon = 'warn', code, command, actions = [] }: Partial<Status> = {}) {
    patch({ status: { words, detail, tone, icon, code, command, actions } })
  }
  const retry = (fn: () => unknown, label = 'Retry'): Action => [label, 'retry', fn]
  /** Stops session `sessionId`'s work: the chat's turn, or a subagent's. */
  const cancelSession = (sessionId: string) => {
    try { acp()?.notify('session/cancel', { sessionId }) } catch { /* The link ended: nothing runs on it. */ }
  }

  // The chat the tab shows, kept with it (none: a new one not sent yet): the tab opens on it again
  // after a reload or a restart.
  const keep = (session: string | null) => send({ llx: 'keep', session: session || null })

  async function make(at: number) {
    const result = await linked().request('session/new', { cwd: state.folder, mcpServers: [] })
    if (at !== epoch) return
    patch({ session: result.sessionId, options: optionsOf(result.configOptions),
      ...(result.availableCommands ? { commands: result.availableCommands } : {}) })
  }
  async function fresh() {
    if (!available()) return
    // A new chat not sent to yet is the new chat: another would be one more empty one.
    if (state.session && state.unsent && !state.switching && !state.entries.length) return focus()
    keep(null)
    const at = epoch
    patch({ switching: true, session: null, unsent: true, status: null, title: 'New Chat' })
    clear()
    try { await make(at) }
    catch (error) {
      if (at === epoch && !agents.waits()) status('No agent could start.', errorText(error), { actions: [retry(fresh)] })
    } finally {
      if (at === epoch) { patch({ switching: false }); focus() }
    }
  }
  // Opens chat `session`, its history told again from its start; whether it opened. `kept`: the
  // chat the tab kept, opened as the tab comes back, which is left for a new chat if it no longer
  // opens (it was deleted).
  async function open(session: string, title?: string | null, { kept = false } = {}) {
    if (!available() || session === state.session) return false
    const at = epoch
    const named = title || state.sessions.find((s) => s.sessionId === session)?.title
    patch({ switching: true, session, unsent: false, status: null, title: named || 'Chat' })
    clear()
    let opened = false
    try {
      const result = await linked().request('session/resume',
        { sessionId: session, cwd: state.folder, mcpServers: [], replayFrom: { type: 'start' } })
      if (current(at, session)) {
        patch({ options: optionsOf(result.configOptions),
          ...(result.availableCommands ? { commands: result.availableCommands } : {}) })
        keep(session)
        opened = true
      }
    } catch (error) {
      if (current(at, session) && !kept) transcript.ended('This chat did not open', errorText(error))
    } finally {
      if (current(at, session) && (opened || !kept)) { transcript.settle(); patch({ switching: false }); focus() }
    }
    if (kept && !opened && current(at, session)) {
      patch({ switching: false })
      await fresh()
    }
    return opened
  }
  const choose = createChoose({ acp, read, patch, available, link: () => epoch, current })
  function ended(label: string, detail?: string, message?: Message) {
    turnRetry = message ? () => prompt(message) : null
    transcript.ended(label, detail, turnRetry)
    queue.pause()
  }
  // A message is its words and its refs; a string is words alone. The turn ends with the
  // session's idle state, which says why (`turns.ts`).
  async function prompt(message: Message) {
    const { text = '', refs = [] } = typeof message === 'string' ? { text: message } : message
    if (!available() || (!text.trim() && !refs.length)) return
    const at = epoch
    turnRetry = null
    patch({ busy: true, started: Date.now(), toast: null })
    transcript.turn(text, refs as Parameters<typeof transcript.turn>[1])
    try {
      if (!state.session) await make(at)
      if (at !== epoch || !state.session) return
      if (state.unsent) keep(state.session)
      patch({ unsent: false })
      // The sources attached are read now, so the agent has what they hold as the message goes;
      // a message with none goes at once.
      const pending = context.blocks(text, refs)
      const [first, ...rest]: ContentBlock[] = Array.isArray(pending) ? pending : await pending
      if (at !== epoch || !first) return
      const end = turns.arm(state.session)
      end.catch(() => { /* A prompt that failed says so below. */ })
      await linked().request('session/prompt', { sessionId: state.session, prompt: [first, ...rest] })
      const { stopReason, usage, error } = await end
      if (at !== epoch) return
      transcript.settle()
      patch({ totals: countTokens(state.totals, usage), turn: usage ? countTokens(null, usage) : state.turn })
      if (stopReason === 'cancelled') ended('Stopped')
      if (stopReason === 'max_tokens' || stopReason === 'max_turn_requests') ended('The reply reached its limit', '', { text, refs })
      if (stopReason === 'refusal') ended('The agent declined to answer', '', { text, refs })
      if (stopReason === 'error') ended('The reply did not finish', error ? errorDetail(error) : '', { text, refs })
    } catch (error) {
      turns.drop(error)
      if (at === epoch) ended('The reply did not finish', errorText(error), { text, refs })
    } finally {
      if (at === epoch) { patch({ busy: false, stopping: false }); list(); queue.next() }
    }
  }
  function answer(id: RpcId, outcome: RequestPermissionOutcome) {
    asks.answer(id, outcome)
  }
  function cancel() {
    if (!state.linked || !state.session || !state.busy || state.stopping) return
    patch({ stopping: true })
    cancelSession(state.session)
    asks.cancelAll()
  }
  function stop() {
    queue.pause()
    cancel()
  }
  function sendNow(id: unknown) {
    queue.rush(id)
    if (state.busy) cancel()
    else queue.next()
  }
  const notifications: ClientNotificationHandlers = {
    'session/update': ({ sessionId, update }) => updates(sessionId, update),
    '_ai.localix/usage/changed': ({ usage }) => daemon.keepUsage(usage),
    '_ai.localix/sessions/changed': changed,
    '_ai.localix/sessions/pending': () => void list(),
    '_ai.localix/harnesses/preparing': agents.preparing,
    '_ai.localix/harnesses/changed': agents.changed,
  }
  function disconnect(detail: string) {
    epoch++
    turns.drop(new Error(detail))
    // The link's end withdraws what it asked (each ask's handler settles); then none is kept.
    line?.end(detail)
    link?.close()
    line = link = null
    asks.clear()
    transcript.settle()
    queue.pause()
    patch({ linked: false, busy: false, stopping: false, switching: false, configuring: false, asks: [],
      options: [], usage: {} })
  }
  // The host ended the link (localixd stopped or did not start): the pipe ends, so the SDK hands
  // over every message that came before the end, in order, and only then is the chat's state
  // dropped. `disconnect` alone closes at once and lets go of what waits (a link replaced).
  async function hostEnded(detail: string, then: () => void) {
    const at = epoch
    const open = link
    line?.end(detail)
    if (open) await open.ended.catch(() => {})
    if (at === epoch) { disconnect(detail); then() }
  }
  // A link begins: the first, or one in place of a link that ended on purpose (`again`: localixd's
  // shared daemon retired after an update), which opens the chat that was open.
  // Else it opens on the chat its tab kept (`kept`: the one it showed before a reload or a
  // restart), and only a tab with none begins a new one.
  async function begun({ folder, version, again, kept }: Begun) {
    const had = again && state.session && !state.unsent ? { session: state.session, title: state.title, kept: false }
      : kept ? { session: kept, title: null, kept: true } : null
    disconnect('the link began again')
    const at = epoch
    clear()
    context.clear()
    patch({ folder, title: 'New Chat', session: null, sessions: [], icons: {}, harnesses: [], status: null })
    line = pipe(wire)
    try {
      const made = await openLink(line, version ?? '', { 'session/request_permission': asks.asked }, notifications)
      if (at !== epoch) return made.close()
      link = made
      const harnesses = made.daemon?.harnesses ?? []
      patch({ linked: true, harnesses, icons: Object.fromEntries(harnesses.map((h) => [h.id, h.icon])) })
      list()
      void agents.read(harnesses)
      await (had ? open(had.session, had.title, { kept: had.kept }) : fresh())
      if (at === epoch && harnesses.length) {
        void daemon.usage('watch')
        void daemon.usage('list')
      }
    } catch (error) {
      if (at === epoch) status('localixd did not answer.', errorText(error), { actions: [retry(connect)] })
    }
  }
  // One frame from the host, `A(name, data, link)`. The tab numbers its links in the order they
  // began: what an older one says late is dropped. One read's messages come as one `batch`.
  function frame(name: string, data: unknown, from?: number) {
    if (from !== undefined) {
      if (from < newestLink) return
      newestLink = from
    }
    if (context.frame(name, data)) return
    const told = linkFrame(data)
    switch (name) {
      case 'begun': return void (isBegun(data) && begun(data))
      case 'recv': return line?.receive(data)
      case 'batch':
        for (const value of Array.isArray(data) ? data : []) line?.receive(value)
        return
      case 'closed':
        return void hostEnded('localixd stopped', () =>
          status(`localixd stopped${told.crashed ? ' unexpectedly' : ''}.`, 'Your chats are kept; connect again to go on.',
            { tone: 'warn', icon: 'plug', actions: [retry(connect, 'Reconnect')] }))
      // localixd was nowhere, so the host installs it before this link begins.
      case 'installing':
        return patch({ status: { icon: 'plug', tone: 'calm',
          words: told.version ? `Installing localixd ${told.version}…` : 'Installing localixd…' } })
      case 'failed':
        return void hostEnded('localixd did not start', () => told.missing
          ? status('localixd could not be installed.', told.why, {
            tone: 'warn', icon: 'plug', command: told.command, actions: [retry(connect)],
          })
          : status('localixd did not start.', told.why, { actions: [retry(connect)] }))
    }
  }
  return {
    snapshot: () => state,
    terminals,
    subscribe(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener) },
    search: daemon.search,
    list: daemon.files,
    ...context,
    fresh, open, choose, prompt, stop, answer, sendNow,
    mergeQueue: () => queue.merge(),
    /** Stops subagent `id`'s work, when it offers that; the chat's own turn goes on. */
    stopSubagent: (id: string) => state.subs[id]?.stoppable && cancelSession(id),
    /** Shows subagent `id`'s own work in place of the chat, or the chat again with null. */
    view: (id: string | null) => patch({ viewing: id && state.subs[id] ? id : null, activity: null }),
    /** Shows chain `id`'s steps in place of the chat (Activity), or the chat again with null. */
    openActivity: (id: Entry['id'] | null) => patch({ activity: id || null }),
    enqueue: (text: string, refs: Queued['refs'] = []) => { if (text.trim() || refs.length) queue.add({ text, refs }) },
    unqueue: queue.take,
    resume: queue.resume,
    refreshUsage: () => daemon.usage('refresh'),
    dismissToast: () => patch({ toast: null }),
    retry: (fn: () => unknown) => { if (fn && fn === turnRetry) fn() },
    frame,
  }
}

export type Chat = ReturnType<typeof createChat>
