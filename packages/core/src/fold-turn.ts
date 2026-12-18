/**
 * A turn's life: `running`, `requires_action` (a question waits: `waiting`, or the session's row
 * says one waits that this device is not sent), `idle` with its stop reason, and the work it keeps
 * running after it (`work.ts`), kept when it goes idle. When a turn ends, streaming items are
 * finished, open questions withdrawn, the cursor kept for the next start, and the next queued
 * prompt sent, unless the person cancelled the turn (other than to send a queued prompt now): then
 * the queue is held until they resume it (S22: only their cancel ends a turn).
 */
import type { KnownStateUpdate } from '@localix-ai/localixd-sdk'
import { isKnownStateUpdate } from '@localix-ai/localixd-sdk'
import type { Item, SessionId, TurnState } from '@localix-code/contracts'

import { errorNotice } from './errors.ts'
import type { Ctx, Folds } from './fold-types.ts'
import { sendNext } from './prompts.ts'
import type { Tx } from './tx.ts'
import { workOf } from './work.ts'
import { liveOf, log, meta, put, setLive } from './tx.ts'
import type { Obj } from './wire.ts'
import { knownTag, metaOf, num, obj, str } from './wire.ts'

/** The item done streaming, or null when it was not streaming. */
function stopped(item: Item, at: number | null): Item | null {
  if (!('streaming' in item) || !item.streaming) return null
  if ('endedAt' in item) return { ...item, streaming: false, endedAt: item.endedAt ?? at }
  return { ...item, streaming: false }
}

/** Every streaming item of the session finished. */
export function finalize(tx: Tx, session: SessionId, at: number | null): void {
  for (const item of tx.state.view.open[session]?.items ?? []) {
    const done = stopped(item, at)
    if (done) put(tx, session, done)
  }
}

/** Thoughts finished: the agent (or the subagent) that had them has moved on. */
export function finalizeThoughts(tx: Tx, ctx: Pick<Ctx, 'session' | 'at' | 'subagent'>): void {
  const items = tx.state.view.open[ctx.session]?.items
  if (!items || items.length === 0) return
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]
    if (!item || item.subagent !== ctx.subagent) continue
    if ('startedAt' in item && 'markdown' in item) {
      const done = stopped(item, ctx.at)
      if (done) put(tx, ctx.session, done)
      else break
    }
  }
}

/** States of a turn under way: going from one to the other is the same turn, its start kept. */
export const UNDER_WAY: { readonly [S in TurnState]: boolean } = {
  idle: false,
  running: true,
  waiting: true,
}

function turn(tx: Tx, ctx: Ctx, state: TurnState, stopReason: string | null): void {
  const now = tx.state.view.open[ctx.session]?.turn
  const same = now !== undefined && UNDER_WAY[now.state] && UNDER_WAY[state]
  const since = same ? (now.since ?? ctx.at) : ctx.at
  meta(tx, ctx.session, { turn: { state, since, stopReason } })
}

/** Stop reasons after which the queue waits for the person. */
const HOLDS_QUEUE = ['cancelled']

/** A turn the daemon ended as failed: the agent's reason, as a notice in the chat. */
function failed(tx: Tx, session: SessionId, update: Obj): void {
  const error = obj(update['error'])
  const reason = str(error ?? {}, 'message')?.trim()
  errorNotice(
    tx,
    session,
    reason ? `The agent could not finish: ${reason}` : 'The agent could not finish its turn.',
    num(error, 'code'),
  )
}

function idle(tx: Tx, ctx: Ctx, update: Obj): void {
  const stopReason = str(update, 'stopReason')
  finalize(tx, ctx.session, ctx.at)
  turn(tx, ctx, 'idle', stopReason ?? 'end_turn')
  if (stopReason === 'error') failed(tx, ctx.session, update)
  const asks = Object.fromEntries(
    Object.entries(tx.state.asks).filter(([, ask]) => ask.session !== ctx.session),
  ) as typeof tx.state.asks
  tx.state = { ...tx.state, asks }
  meta(tx, ctx.session, { asks: [] })
  const live = liveOf(tx, ctx.session)
  const halted = live?.cancelled === true || HOLDS_QUEUE.includes(stopReason ?? '')
  const held = halted && live?.rushing !== true
  setLive(tx, ctx.session, (now) => ({
    inFlight: false,
    cancelled: false,
    rushing: false,
    turnCursor: ctx.cursor ?? now.cursor,
  }))
  if (!held) return sendNext(tx, ctx.session)
  const queued = (tx.state.view.open[ctx.session]?.queue.length ?? 0) > 0
  if (queued) meta(tx, ctx.session, { queueHeld: true })
}

/**
 * Whether the session's row says its turn waits. A question goes only to a device that may answer
 * it and the agent says only that its turn runs, so a device that may only watch learns of the
 * wait from the daemon's word on the row (`ai.localix/turn`) alone.
 */
const rowWaits = (tx: Tx, session: SessionId): boolean =>
  tx.state.view.sessions.some((row) => row.id === session && row.turn === 'waiting')

/**
 * The daemon's word on the row for an open chat whose turn is under way: running, or waiting on
 * a question. A row never ends a turn or starts one (the chat's own stream does, with all that
 * goes with it), and a question this device holds keeps the turn waiting.
 */
export function rowTurn(tx: Tx, session: SessionId, said: TurnState): void {
  const now = tx.state.view.open[session]
  if (!now || !UNDER_WAY[now.turn.state] || !UNDER_WAY[said]) return
  const state: TurnState = now.asks.length > 0 ? 'waiting' : said
  if (state !== now.turn.state) meta(tx, session, { turn: { ...now.turn, state } })
}

const STATES: {
  readonly [K in KnownStateUpdate['state']]: (tx: Tx, ctx: Ctx, update: Obj) => void
} = {
  running: (tx, ctx) => {
    const asked = (tx.state.view.open[ctx.session]?.asks.length ?? 0) > 0
    turn(tx, ctx, asked || rowWaits(tx, ctx.session) ? 'waiting' : 'running', null)
  },
  requires_action: (tx, ctx) => turn(tx, ctx, 'waiting', null),
  idle,
  // The agent could not tell: the turn stays as it was.
  unknown: (tx) => log(tx, 'debug', "a turn state 'unknown' was skipped"),
}

export const FOLD_TURN: Folds<'state_update' | 'replay_complete'> = {
  state_update: (tx, ctx, update) => {
    const work = workOf(update)
    if (work) setLive(tx, ctx.session, () => ({ background: work }))
    const state = knownTag(update, isKnownStateUpdate, (known) => known.state)
    if (!state) return log(tx, 'debug', `a turn state '${str(update, 'state')}' was skipped`)
    STATES[state](tx, ctx, update)
  },
  replay_complete: (tx, ctx) => {
    const history = metaOf('UpdateSessionNotification', ctx.params, 'ai.localix/history')
    const current = liveOf(tx, ctx.session)
    // An incremental `_ai.localix/after` replay omits `ai.localix/history`: keep what was known.
    const older = history !== null ? (history.older ?? null) : (current?.older ?? null)
    setLive(tx, ctx.session, (live) => ({ older, turnCursor: ctx.cursor ?? live.cursor }))
    meta(tx, ctx.session, { open: 'live', history: older ? 'more' : 'complete' })
    const currentTurn = tx.state.view.open[ctx.session]?.turn.state
    if (currentTurn === 'idle') finalize(tx, ctx.session, ctx.at)
  },
}
