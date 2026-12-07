/**
 * What the host keeps and shows outside the pages, sent only when it changed: the status bar
 * (phase, sessions running and waiting, the fullest window of the plan in use, every plan) and the persisted state (routes,
 * open sessions with the cursor at their last turn's end).
 */
import type { TurnState } from '@localix-code/contracts'

import type { Persisted, StatusView } from './api.ts'
import type { CoreState } from './state.ts'
import type { Tx } from './tx.ts'
import { effect } from './tx.ts'
import { worstWindow } from './usage.ts'

const RUNNING: { readonly [K in TurnState]: number } = { idle: 0, running: 1, waiting: 0 }
const WAITING: { readonly [K in TurnState]: number } = { idle: 0, running: 0, waiting: 1 }

function statusOf(state: CoreState): StatusView {
  const turns = new Map(state.view.sessions.map((row) => [row.id, row.turn]))
  for (const session of Object.values(state.view.open)) turns.set(session.id, session.turn.state)
  const count = (table: typeof RUNNING) =>
    [...turns.values()].reduce((sum, turn) => sum + table[turn], 0)
  return {
    phase: state.view.connection.phase,
    settled: state.view.connection.problem?.settled === true,
    running: count(RUNNING),
    waiting: count(WAITING),
    background: Object.values(state.live).reduce((sum, live) => sum + live.background.length, 0),
    limit: worstWindow(state),
    plans: state.view.limits,
  }
}

function persistedOf(state: CoreState): Persisted {
  const open = Object.values(state.view.open).map((session) => ({
    id: session.id,
    cwd: session.cwd,
    cursor: state.live[session.id]?.turnCursor ?? null,
  }))
  return { routes: state.routes, open }
}

/** `status` and `persist` effects for what changed since they were last sent. */
export function report(tx: Tx): void {
  const status = statusOf(tx.state)
  const persisted = persistedOf(tx.state)
  const said = { status: JSON.stringify(status), persist: JSON.stringify(persisted) }
  if (said.status !== tx.state.said.status) effect(tx, { kind: 'status', status })
  if (said.persist !== tx.state.said.persist) effect(tx, { kind: 'persist', persisted })
  tx.state = { ...tx.state, said }
}
