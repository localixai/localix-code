/**
 * The one moment the core waits for (S9): worked out from the state after every step and asked of
 * the host as one `timer`, so nothing that clears one wait can lose another. A connection waited
 * for, a doubt's end, a silence, the end of what holds a hidden page's connection, and the
 * questions a drop left are each a moment in the state; the earliest is armed. A silence only moves
 * later with every message, so the timer armed for an earlier one is left to ring and is armed
 * again then.
 */
import type { TurnState } from '@localix-code/contracts'

import type { Conn } from './conn.ts'
import type { CoreState } from './state.ts'
import type { Tx } from './tx.ts'
import { servesTools } from './tx.ts'

/** How long a machine reached over a network may say nothing before it is asked whether it is
 *  there: while the page is shown, and while something holds a hidden page's connection. */
export const SILENCE_MS = 30_000
const HIDDEN_SILENCE_MS = 300_000

/** The same while the page is shown and an agent works: what it does is being watched, so a stream
 *  gone dead without a close is found soon. */
export const WATCHED_SILENCE_MS = 10_000

/** How long after a message went with nothing heard since the connection is asked. */
const UNHEARD_MS = 4_000

/** How long a hidden page's connection may stay down before what holds it for work lets go. */
export const RELEASE_MS = 600_000

const AT_WORK: { readonly [T in TurnState]: boolean } = {
  idle: false,
  running: true,
  waiting: true,
}

/** Whether an agent works on the machine, as last heard. */
const working = (state: CoreState): boolean =>
  state.view.sessions.some((row) => AT_WORK[row.turn]) ||
  Object.values(state.view.open).some((chat) => AT_WORK[chat.turn.state])

/** Whether the connection is kept for work alone, which has an end. */
const heldForWork = (state: CoreState): boolean =>
  !state.conn.released &&
  (state.conn.holds.includes('work') || (servesTools({ state }) && working(state)))

/** Whether something needs the connection of a page out of sight. */
const held = (state: CoreState): boolean =>
  state.conn.holds.some((why) => why !== 'work') || heldForWork(state) || unheard(state)

/** Whether something the person said may not have come: an answer pressed on a notice, say. */
const unheard = (state: CoreState): boolean =>
  state.conn.saidAt !== null || Object.values(state.kept).some((kept) => kept.answer !== null)

/** Whether a connection may be made now: always to a daemon on this computer; to a machine over a
 *  network while there is one, and the page is shown or held. */
export const wanted = (state: CoreState): boolean =>
  !state.conn.far || (state.conn.online && (state.conn.shown || held(state)))

const silence = (state: CoreState): number => {
  if (!state.conn.shown) return HIDDEN_SILENCE_MS
  return working(state) ? WATCHED_SILENCE_MS : SILENCE_MS
}

interface Moment {
  readonly at: number
  /** Only ever moves later: a timer armed for an earlier moment does. */
  readonly lazy: boolean
}

const at = (moment: number): Moment => ({ at: moment, lazy: false })

/** When a stream that says nothing is asked whether it is alive; null while it need not be. */
export function silenceDue(state: CoreState): number | null {
  const { conn } = state
  // One let go for a new connection is asked nothing: its moment past would ring without an end.
  const asked = conn.doubted !== null || conn.replacing
  if (!conn.far || !conn.alive || !conn.greeted || asked || !wanted(state)) return null
  const silent = conn.heardAt + silence(state)
  return conn.saidAt === null ? silent : Math.min(silent, conn.saidAt + UNHEARD_MS)
}

/** When what holds a hidden page's connection for work lets go; null while nothing is to end. */
export function releaseDue(state: CoreState): number | null {
  const { conn } = state
  if (!conn.far || conn.shown || conn.downAt === null || !heldForWork(state)) return null
  return conn.downAt + RELEASE_MS
}

/** When the next connection is made; null while none is waited for, or none may be made. */
export function connectDue(state: CoreState): number | null {
  const { retryAt, alive, floor } = state.conn
  return alive || retryAt === null || !wanted(state) ? null : Math.max(retryAt, floor)
}

function moments(state: CoreState): Moment[] {
  const { doubted, alive } = state.conn
  const asked = Object.values(state.kept).map((kept) => kept.until)
  const silent = silenceDue(state)
  const due = [connectDue(state), alive ? doubted : null, releaseDue(state), ...asked]
  return [
    ...due.flatMap((moment) => (moment === null ? [] : [at(moment)])),
    ...(silent === null ? [] : [{ at: silent, lazy: true }]),
  ]
}

const setArmed = (tx: Tx, armed: number | null): void => {
  const conn: Conn = { ...tx.state.conn, armed }
  tx.state = { ...tx.state, conn }
}

/** Asks the host for the earliest moment, when it is not the one it was asked for. */
export function arm(tx: Tx): void {
  const [first] = moments(tx.state).toSorted((one, other) => one.at - other.at)
  const { armed } = tx.state.conn
  const next = first?.at ?? null
  if (next === armed) return
  if (first?.lazy === true && armed !== null && armed < first.at) return
  setArmed(tx, next)
  tx.effects.push({ kind: 'timer', at: next })
}

/** The timer rang: it is armed for nothing now. How late it rang, in ms: a device that slept. */
export function rang(tx: Tx): number {
  const { armed } = tx.state.conn
  setArmed(tx, null)
  return armed === null ? 0 : Math.max(0, tx.now - armed)
}
