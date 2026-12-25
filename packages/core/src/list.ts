/**
 * The session list (TERM-161): read whole on every connection (`session/list`, page by page into a
 * staged list, shown once at its last page) and kept current by `_ai.localix/sessions/changed`. A
 * change that comes while the list is read is applied to the staged list too, in the order the
 * daemon sent them, so the list shown at the end is the daemon's as of its last page with every
 * later change on it. There is no cursor and no catch-up: a connection made again reads it again.
 * Also the device's grant, which the daemon pushes the same way.
 */
import type { Listing, SessionRow, TurnState } from '@localix-code/contracts'
import { TURN_STATES } from '@localix-code/contracts'

import { askedOf, harnessViews, deniedOf, roleless } from './daemon.ts'
import { closeLocal, openSession } from './open.ts'
import { harnessesChanged } from './draft.ts'
import { rowTurn } from './fold-turn.ts'
import { harnessOf } from './session-meta.ts'
import { resetTasks } from './tasks/index.ts'
import { UNDER_WAY } from './turn.ts'
import type { Tx } from './tx.ts'
import { call, emit, log, meta, setConn } from './tx.ts'
import type { Obj } from './wire.ts'
import { child, list, metaOf, obj, sessionOf, str, time, within } from './wire.ts'

/** Whether localixd made an entry's session for a client: the list holds no other (LXD-051),
 *  so a session an older daemon still lists from its agent's own list is left out. */
const madeHere = (entry: Obj | null): boolean =>
  metaOf('SessionInfo', entry, 'ai.localix/origin') === 'made'

/** A row's moments: the time it shows (its last message), its order and its creation. */
function momentsOf(entry: Obj | null, turn: Obj | null) {
  const times = metaOf('SessionInfo', entry, 'ai.localix/times') ?? null
  const updatedAt = time(entry, 'updatedAt') ?? time(turn, 'since') ?? 0
  return {
    updatedAt,
    orderAt: time(times, 'promptedAt') ?? updatedAt,
    createdAt: time(times, 'createdAt'),
  }
}

/**
 * A list entry (`SessionInfo` with its `_meta`) as a row; a change's session (`SessionEntry`) is
 * the same entry, harness and turn alike, so both are read as a `SessionInfo`.
 */
function rowOf(entry: Obj | null): SessionRow | null {
  const id = sessionOf(entry)
  if (!id || !madeHere(entry)) return null
  const turn = metaOf('SessionInfo', entry, 'ai.localix/turn')
  const state = within<TurnState>(TURN_STATES, turn?.state ?? null, 'idle')
  const stopReason = UNDER_WAY[state] ? null : (turn?.stopReason ?? null)
  return {
    id,
    title: str(entry, 'title') ?? '',
    cwd: str(entry, 'cwd') ?? '',
    harness: harnessOf('SessionInfo', entry),
    turn: state,
    ...(stopReason === null ? {} : { stopReason }),
    ...momentsOf(entry, turn ?? null),
  }
}

/** The list read whole: the view says it is recovering while a list it already showed is read
 *  again after a drop. */
export function requestList(tx: Tx): void {
  if (tx.state.view.listing !== 'loading') recovering(tx, true)
  setConn(tx, { listStage: [] })
  call(tx, 'session/list', {}, { kind: 'list', page: 0 })
}

/** The recovery is over, caught up or not. */
export const endRecovery = (tx: Tx): void => {
  setConn(tx, { listStage: null })
  recovering(tx, false)
}

function recovering(tx: Tx, now: boolean): void {
  const connection = tx.state.view.connection
  if ((connection.recovering ?? false) === now) return
  emit(tx, { op: 'connection', connection: { ...connection, recovering: now } })
}

/** `rows` with `row` in its place, or added at the end. */
function withRow(rows: readonly SessionRow[], row: SessionRow): readonly SessionRow[] {
  const at = rows.findIndex((entry) => entry.id === row.id)
  return at === -1 ? [...rows, row] : rows.with(at, row)
}

/** Opens any session a view's route already asked for before `session/list` arrived. */
function openRoutedSessions(tx: Tx): void {
  for (const route of Object.values(tx.state.routes)) {
    if (!('session' in route) || tx.state.live[route.session]) continue
    if (tx.state.view.sessions.some((row) => row.id === route.session)) {
      openSession(tx, route.session, null)
    }
  }
}

export function onList(tx: Tx, page: number, result: unknown): void {
  const answer = obj(result)
  const rows = list(answer, 'sessions').flatMap((entry) => rowOf(entry) ?? [])
  const staged = rows.reduce(withRow, page === 0 ? [] : (tx.state.conn.listStage ?? []))
  const next = str(answer, 'nextCursor')
  if (next) {
    setConn(tx, { listStage: staged })
    return call(tx, 'session/list', { cursor: next }, { kind: 'list', page: page + 1 })
  }
  const partial = metaOf('ListSessionsResponse', answer, 'ai.localix/list')?.partial === true
  const listing: Listing = partial ? 'partial' : 'complete'
  emit(tx, { op: 'sessions', rows: staged, listing })
  // A chat opened before the list came may show a turn whose page did not hold its beginning.
  for (const row of staged) if (tx.state.live[row.id]?.turnUnsaid) rowTurn(tx, row.id, row.turn)
  endRecovery(tx)
  openRoutedSessions(tx)
}

type Change = (tx: Tx, change: Obj) => void

/** A change that comes while the list is read goes on the staged list as well as the shown one. */
function stage(tx: Tx, change: (rows: readonly SessionRow[]) => readonly SessionRow[]): void {
  const staged = tx.state.conn.listStage
  if (staged) setConn(tx, { listStage: change(staged) })
}

const upsert: Change = (tx, change) => {
  const row = rowOf(child(change, 'session'))
  if (!row) return log(tx, 'debug', 'a session change without its session')
  stage(tx, (rows) => withRow(rows, row))
  emit(tx, { op: 'row', row })
  if (tx.state.view.open[row.id]) {
    meta(tx, row.id, { title: row.title, harness: row.harness })
    rowTurn(tx, row.id, row.turn)
  } else {
    openRoutedSessions(tx)
  }
}

const CHANGES: Readonly<Record<string, Change>> = {
  created: upsert,
  updated: upsert,
  deleted: (tx, change) => {
    const id = sessionOf(change)
    if (!id) return
    stage(tx, (rows) => rows.filter((row) => row.id !== id))
    emit(tx, { op: 'row.remove', id })
    closeLocal(tx, id)
  },
}

function applyChange(tx: Tx, change: Obj): void {
  const op = str(change, 'op') ?? ''
  const handle = Object.hasOwn(CHANGES, op) ? CHANGES[op] : undefined
  if (!handle) return log(tx, 'debug', `an unknown session change '${op}'`)
  handle(tx, change)
}

export function onChanged(tx: Tx, params: unknown): void {
  const change = obj(params)
  if (change) applyChange(tx, change)
}

export function onHarnesses(tx: Tx, params: unknown): void {
  const said = obj(params)
  harnessesChanged(tx, harnessViews(list(said, 'harnesses')), list(said, 'changed'))
}

/** The device's grant changed: what it may see of the tasks is read again (`tasks/sync.ts`). */
export function onAccess(tx: Tx, params: unknown): void {
  const access = child(obj(params), 'access')
  const [denied, asked] = [deniedOf(access), askedOf(access)]
  // The role given or taken is said anew each time: a device let in drops the mark.
  const { noRole: _was, ...kept } = tx.state.view.connection
  emit(tx, { op: 'connection', connection: { ...kept, denied, asked, ...roleless(access) } })
  resetTasks(tx)
}
