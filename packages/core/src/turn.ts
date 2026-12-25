/**
 * Where a chat's turn stands, and what its open questions make of it. The daemon ends no question
 * with the turn: a subagent working on after it still waits for its answer. So a chat reads
 * `waiting` while a question is open, as its row does (`ai.localix/turn`), and when its own turn
 * has ended that end is kept beside (`Live.rested`): with the last question gone the chat is idle
 * again as it was, and nothing meanwhile takes the turn for one under way.
 */
import type { SessionId, TurnState, TurnView } from '@localix-code/contracts'

import type { Tx } from './tx.ts'
import { liveOf, meta, setLive } from './tx.ts'

/** The turn's state once its last question is gone: it goes on running. */
export const ANSWERED: { readonly [K in TurnState]: TurnState } = {
  idle: 'idle',
  running: 'running',
  waiting: 'running',
}

/**
 * States of a turn under way: going from one to the other is the same turn, its start kept, and a
 * new prompt waits.
 */
export const UNDER_WAY: { readonly [S in TurnState]: boolean } = {
  idle: false,
  running: true,
  waiting: true,
}

/** A chat's own turn: ended, whatever a question left open makes the chat read. */
export const turnOf = (tx: Tx, session: SessionId): TurnView | undefined =>
  liveOf(tx, session)?.rested ?? tx.state.view.open[session]?.turn

/** Whether the chat's own turn is under way. */
export function runs(tx: Tx, session: SessionId): boolean {
  const turn = turnOf(tx, session)
  return turn !== undefined && UNDER_WAY[turn.state]
}

/** The chat's own turn is `turn`, shown as the questions open in it make it read. */
export function setTurn(tx: Tx, session: SessionId, turn: TurnView): void {
  const view = tx.state.view.open[session]
  if (!view) return
  const asked = view.asks.length > 0
  const rests = asked && !UNDER_WAY[turn.state]
  const rested = liveOf(tx, session)?.rested ?? null
  const since = rested ? view.turn.since : tx.now
  setLive(tx, session, () => ({ rested: rests ? turn : null }))
  const shown: TurnView = rests
    ? { state: 'waiting', since, stopReason: null }
    : { ...turn, state: asked ? 'waiting' : turn.state }
  meta(tx, session, { turn: shown })
}
