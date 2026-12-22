/**
 * Opening sessions: `session/resume` answered with the chat's history as one page (`page.ts`):
 * its newest turns, or what came after the last cursor folded when it was open here before (older
 * history is `older.ts`'s); a gap in the stream; and a session gone.
 * Closing a page never closes a session (S22): nothing here cancels.
 */
import type { SetSessionConfigOptionRequest } from '@localix-ai/localixd-sdk'
import type { OptionView, SessionId, SessionRow, SessionView } from '@localix-code/contracts'

import { dropAccessAsks } from './access-asks.ts'
import type { CallError } from './link.ts'
import { refusedOpen } from './errors.ts'
import { commandsOf, optionsOf, typedOf, withValue } from './options.ts'
import { foldPage, pageFrom } from './page.ts'
import { harnessOf } from './session-meta.ts'
import { newLive, without } from './state.ts'
import { setTurn, turnOf, UNDER_WAY } from './turn.ts'
import type { Tx } from './tx.ts'
import { asksBut, call, emit, liveOf, log, mcpServers, meta, setLive } from './tx.ts'
import { list, metaOf, obj, sessionOf, str } from './wire.ts'
import { askSignIn } from './sign-in.ts'
import { dropSignInTerminal } from './sign-in-terminal.ts'

/** Maximum number of hot open sessions kept in memory before evicting oldest idle unpinned ones. */
const MAX_OPEN_SESSIONS = 8

export function touchOpen(tx: Tx, id: SessionId): void {
  const next = tx.state.openOrder.filter((entry) => entry !== id)
  next.push(id)
  tx.state = { ...tx.state, openOrder: next }
}

function isPinned(tx: Tx, id: SessionId): boolean {
  for (const route of Object.values(tx.state.routes)) {
    if ('session' in route && route.session === id) return true
  }
  const live = tx.state.live[id]
  if (live?.inFlight || (live && live.background.length > 0)) return true
  const view = tx.state.view.open[id]
  if (!view) return false
  // The queue lives in the view alone: a chat let go with prompts waiting would lose them.
  return UNDER_WAY[view.turn.state] || view.asks.length > 0 || view.queue.length > 0
}

export function evictOverflow(tx: Tx): void {
  while (Object.keys(tx.state.live).length > MAX_OPEN_SESSIONS) {
    const victim = tx.state.openOrder.find((id) => id in tx.state.live && !isPinned(tx, id))
    if (!victim) return
    closeLocal(tx, victim)
  }
}

type Place = Pick<SessionRow, 'title' | 'cwd' | 'harness'> & { readonly turn?: SessionRow['turn'] }

export function freshView(id: SessionId, place: Place, open: SessionView['open']): SessionView {
  return {
    id,
    title: place.title,
    cwd: place.cwd,
    harness: place.harness,
    open,
    turn: { state: place.turn ?? 'idle', since: null, stopReason: null },
    items: [],
    asks: [],
    options: [],
    commands: [],
    plan: [],
    usage: null,
    history: 'loading',
    queue: [],
    queueHeld: false,
    suggestions: [],
    subagents: [],
    background: [],
  }
}

/** Asks for the chat with its history in the answer; what the chat shows stays until then. */
export function resume(tx: Tx, id: SessionId): void {
  const live = liveOf(tx, id)
  if (!live) return
  const replayFrom = pageFrom(tx, id)
  setLive(tx, id, () => ({ resumed: true }))
  meta(tx, id, { open: 'opening' })
  call(
    tx,
    'session/resume',
    { sessionId: id, cwd: live.cwd, mcpServers: mcpServers(tx, id), replayFrom },
    {
      kind: 'resume',
      session: id,
    },
  )
}

/** Opens a session in the view and resumes it now, or once the daemon has answered. */
export function openSession(tx: Tx, id: SessionId, cwd: string | null): void {
  const existing = liveOf(tx, id)
  if (existing) {
    touchOpen(tx, id)
    if (!existing.resumed && tx.state.conn.greeted) resume(tx, id)
    return
  }
  const row = tx.state.view.sessions.find((entry) => entry.id === id)
  // A chat not listed yet (the list comes after the connection) opens in the workspace's folder
  // when it has one: the app's tab is one folder, and so is an editor's single-folder window.
  const only =
    tx.state.view.workspace.folders.length === 1 ? tx.state.view.workspace.folders[0] : null
  const folder = row?.cwd ?? cwd ?? only?.path ?? null
  if (folder === null) return log(tx, 'warn', `session ${id} is not listed; it cannot be opened`)
  const place = row ?? { title: '', cwd: folder, harness: null }
  tx.state = { ...tx.state, live: { ...tx.state.live, [id]: newLive(folder) } }
  touchOpen(tx, id)
  emit(tx, { op: 'session.open', session: freshView(id, place, 'opening') })
  evictOverflow(tx)
  askSignIn(tx, place.harness?.id ?? null)
  if (tx.state.conn.greeted) resume(tx, id)
}

/** Every open session not yet resumed on this connection, active routes first. */
export function resumeAll(tx: Tx): void {
  const active = new Set<SessionId>()
  for (const route of Object.values(tx.state.routes)) {
    if ('session' in route) active.add(route.session)
  }
  for (const id of active) {
    if (id in tx.state.view.open && liveOf(tx, id)?.resumed === false) resume(tx, id)
  }
  for (const { id } of Object.values(tx.state.view.open)) {
    if (!active.has(id) && liveOf(tx, id)?.resumed === false) resume(tx, id)
  }
}

/** Re-applies the person's chosen mode when a resume resets it to another value it still offers. */
function restoreChosenMode(tx: Tx, id: SessionId, options: readonly OptionView[]): void {
  const chosen = liveOf(tx, id)?.chosenMode
  if (!chosen) return
  const option = options.find((entry) => entry.id === chosen.option || entry.category === 'mode')
  if (!option || option.value === chosen.value || !withValue(option, chosen.value)) return
  const typed = typedOf(option, chosen.value)
  if (!typed) return
  const params = {
    sessionId: id,
    configId: option.id,
    ...typed,
  } as SetSessionConfigOptionRequest
  call(tx, 'session/set_config_option', params, { kind: 'option', session: id })
}

export function onResumed(tx: Tx, id: SessionId, result: unknown): void {
  const answer = obj(result)
  const page = metaOf('ResumeSessionResponse', answer, 'ai.localix/page')
  if (page) foldPage(tx, id, page)
  const harness = harnessOf('ResumeSessionResponse', answer)
  const options = optionsOf(list(answer, 'configOptions'))
  const history = liveOf(tx, id)?.older ? 'more' : 'complete'
  meta(tx, id, {
    ...(page ? {} : { open: 'live' as const, history }),
    options,
    ...(answer && 'availableCommands' in answer
      ? { commands: commandsOf(list(answer, 'availableCommands')) }
      : {}),
    ...(harness ? { harness } : {}),
  })
  restoreChosenMode(tx, id, options)
}

/** JSON-RPC errors where retrying `session/resume` cannot succeed (not offered or gone). */
const PERMANENT_RESUME: ReadonlySet<number> = new Set([-32601, -32002])

export function onResumeFailed(tx: Tx, id: SessionId, error: CallError): void {
  if (!PERMANENT_RESUME.has(error.code)) setLive(tx, id, () => ({ resumed: false }))
  const history = liveOf(tx, id)?.older ? 'more' : 'complete'
  meta(tx, id, { open: 'live', history })
  refusedOpen(tx, id, error)
}

/** Forgets a session here: deleted, or gone from the daemon. */
export function closeLocal(tx: Tx, id: SessionId): void {
  if (tx.state.view.open[id]) emit(tx, { op: 'session.close', id })
  tx.state = {
    ...tx.state,
    live: without(tx.state.live, id),
    openOrder: tx.state.openOrder.filter((entry) => entry !== id),
    asks: asksBut(tx.state, id),
  }
}

/** The daemon's process ended: questions are gone, every session opens again on the next one. */
export function detachAll(tx: Tx): void {
  for (const { id } of Object.values(tx.state.view.open)) {
    setLive(tx, id, () => ({ resumed: false, inFlight: false }))
    const turn = turnOf(tx, id)
    meta(tx, id, { open: 'opening', asks: [] })
    // One only a question kept waiting is idle again: no update will come to say so.
    if (turn) setTurn(tx, id, turn)
  }
  tx.state = { ...tx.state, asks: {}, unshown: {} }
  dropAccessAsks(tx)
  dropSignInTerminal(tx)
  const { agents } = tx.state.view
  const staleAgents =
    agents.asking !== null ||
    agents.waiting !== null ||
    agents.preparing.length > 0 ||
    Object.keys(agents.busy).length > 0 ||
    agents.catalog === 'loading'
  if (staleAgents) {
    emit(tx, {
      op: 'agents',
      agents: {
        ...agents,
        asking: null,
        waiting: null,
        busy: {},
        preparing: [],
        ...(agents.catalog === 'loading' ? { catalog: 'idle' as const } : {}),
      },
    })
  }
}

/**
 * `_ai.localix/session/gap`: the stream skipped updates for this client (it fell behind, or the
 * daemon no longer holds them): the chat is asked for again, and its page takes their place.
 */
export function onGap(tx: Tx, params: unknown): void {
  const body = obj(params)
  const id = sessionOf(body)
  if (!id || !tx.state.view.open[id]) return
  log(tx, 'info', `session ${id} skipped updates (${str(body, 'reason') ?? '?'})`)
  if (tx.state.conn.greeted) resume(tx, id)
}
