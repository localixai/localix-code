/**
 * Opening sessions: `session/resume` (`opening.ts`) answered with the chat's history as one page (`page.ts`):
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
import { awaitAsked, dropKept, keepAsks } from './kept-asks.ts'
import { resume } from './opening.ts'
import { giveBack } from './outgoing.ts'
import { FOLLOWS, foldPage } from './page.ts'
import { sayAgain } from './prompts.ts'
import { retake } from './queue-edit.ts'
import { onQueue } from './queue.ts'
import { harnessOf } from './session-meta.ts'
import { newLive, without } from './state.ts'
import { runs, setTurn, turnOf, UNDER_WAY } from './turn.ts'
import type { Tx } from './tx.ts'
import { asksBut, call, emit, liveOf, log, meta, setLive } from './tx.ts'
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
  // What localixd has not said it has is here alone.
  const here =
    live && live.sent.length + live.outgoing.length + live.taking.length + live.asks.length > 0
  if (here || live?.merging || (live && live.background.length > 0)) return true
  const view = tx.state.view.open[id]
  if (!view) return false
  return UNDER_WAY[view.turn.state] || view.asks.length > 0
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
    queueHeld: null,
    suggestions: [],
    subagents: [],
    background: [],
  }
}

/**
 * Reads the rest of a chat opened mid-turn (`page.ts`), as it came to rest: its turn ended, and
 * nothing in its queue begins the next one at once.
 */
export function readRest(tx: Tx, id: SessionId): void {
  const view = tx.state.view.open[id]
  if (!view || !liveOf(tx, id)?.partial || !tx.state.conn.greeted) return
  const goesOn = view.queue.length > 0 && view.queueHeld === null
  if (view.open !== 'live' || goesOn || runs(tx, id)) return
  setLive(tx, id, () => ({ cursor: null }))
  resume(tx, id)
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

/** The chats on the screen. */
const onScreen = (tx: Tx): ReadonlySet<SessionId> =>
  new Set(Object.values(tx.state.routes).flatMap((r) => ('session' in r ? [r.session] : [])))

/**
 * A connection to a machine over a network is made again: the chats on the screen are asked for as
 * it opens, before the machine greeted, which is a round trip less to look at (TERM-160). Only
 * those read here before, so what comes is what they missed.
 */
export function resumeAhead(tx: Tx): void {
  if (!tx.state.conn.far) return
  for (const id of onScreen(tx)) {
    const live = liveOf(tx, id)
    if (id in tx.state.view.open && live?.resumed === false && live.cursor !== null) resume(tx, id)
  }
}

/** Every open session not yet resumed on this connection, active routes first. */
export function resumeAll(tx: Tx): void {
  const active = onScreen(tx)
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
  onQueue(tx, id, metaOf('ResumeSessionResponse', answer, 'ai.localix/queue'))
  // What the last connection may have lost, in the order it was said.
  retake(tx, id)
  const follows = page !== null && FOLLOWS[page.from] === true
  sayAgain(tx, id, follows)
  awaitAsked(tx, id)
  if (follows) readRest(tx, id)
}

/** JSON-RPC errors where retrying `session/resume` cannot succeed (not offered or gone). */
const PERMANENT_RESUME: ReadonlySet<number> = new Set([-32601, -32002])

export function onResumeFailed(tx: Tx, id: SessionId, error: CallError): void {
  if (!PERMANENT_RESUME.has(error.code)) setLive(tx, id, () => ({ resumed: false }))
  const live = liveOf(tx, id)
  const history = live?.older || live?.partial ? 'more' : 'complete'
  meta(tx, id, { open: 'live', history })
  refusedOpen(tx, id, error)
  dropKept(tx, id)
  // Nothing said here would be answered: the person says it again once the chat opens.
  setLive(tx, id, () => ({ refused: true, asks: [], taking: [], merging: null }))
  giveBack(tx, id, error)
}

/** Forgets a session here: deleted, or gone from the daemon. */
export function closeLocal(tx: Tx, id: SessionId): void {
  dropKept(tx, id)
  if (tx.state.view.open[id]) emit(tx, { op: 'session.close', id })
  tx.state = {
    ...tx.state,
    live: without(tx.state.live, id),
    openOrder: tx.state.openOrder.filter((entry) => entry !== id),
    asks: asksBut(tx.state, id),
  }
}

/** The daemon's process ended: every session opens again on the next one. Questions are gone, but
 *  for those of a machine whose connection drops and mends by itself (`kept-asks.ts`). */
export function detachAll(tx: Tx, mends: boolean): void {
  if (mends) keepAsks(tx)
  else dropKept(tx)
  for (const { id } of Object.values(tx.state.view.open)) {
    setLive(tx, id, () => ({ resumed: false, refused: false }))
    const turn = turnOf(tx, id)
    const asks = mends ? (tx.state.view.open[id]?.asks ?? []) : []
    meta(tx, id, { open: 'opening', asks })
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
