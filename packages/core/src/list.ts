/**
 * The session list: read whole once (`session/list`, page by page), kept current by
 * `_ai.localix/sessions/changed` and `sessions/pending`, and after a restart caught up from its
 * cursor by `_ai.localix/sessions/since` instead of read again. Also plan usage and the device's
 * grant, which the daemon pushes the same way.
 */
import type { Listing, SessionOrigin, SessionRow, TurnState } from '@localix-code/contracts'
import { harnessId, SESSION_ORIGINS, TURN_STATES } from '@localix-code/contracts'

import { askedOf, harnessViews, deniedOf, roleless } from './daemon.ts'
import { closeLocal, openSession } from './open.ts'
import { harnessesChanged } from './draft.ts'
import { rowTurn } from './fold-turn.ts'
import { resetTasks } from './tasks/index.ts'
import type { Tx } from './tx.ts'
import { call, emit, log, meta, setConn } from './tx.ts'
import type { Obj } from './wire.ts'
import { child, list, metaOf, obj, sessionOf, str, strings, time, within } from './wire.ts'

/** Where an entry's session came from, as localixd says it; null where it says nothing. */
const originOf = (entry: Obj | null): string | null =>
  metaOf('SessionInfo', entry, 'ai.localix/origin') ?? null

/**
 * A list entry (`SessionInfo` with its `_meta`) as a row; a change's session (`SessionEntry`) is
 * the same entry, harness and turn alike, so both are read as a `SessionInfo`.
 */
function rowOf(entry: Obj | null): SessionRow | null {
  const id = sessionOf(entry)
  if (!id) return null
  const harness = metaOf('SessionInfo', entry, 'ai.localix/harness')
  const harnessKey = harnessId(harness?.id ?? '')
  const turn = metaOf('SessionInfo', entry, 'ai.localix/turn')
  return {
    id,
    title: str(entry, 'title') ?? '',
    cwd: str(entry, 'cwd') ?? '',
    harness: harnessKey ? { id: harnessKey, name: harness?.name ?? harnessKey } : null,
    turn: within<TurnState>(TURN_STATES, turn?.state ?? null, 'idle'),
    updatedAt: time(entry, 'updatedAt') ?? time(turn, 'since') ?? 0,
    // A value this client does not know yet reads as unknown, as the daemon's docs ask.
    origin: within<SessionOrigin>(SESSION_ORIGINS, originOf(entry), 'unknown'),
  }
}

/** The list read whole, or caught up from its cursor after a restart. */
export function requestList(tx: Tx): void {
  const cursor = tx.state.conn.listCursor
  if (cursor) {
    // Back after a drop: what is shown may be behind until the catch-up is taken.
    recovering(tx, true)
    return call(tx, '_ai.localix/sessions/since', { cursor }, { kind: 'since' })
  }
  call(tx, 'session/list', {}, { kind: 'list', page: 0 })
}

/** The recovery is over, caught up or not. */
export const endRecovery = (tx: Tx): void => recovering(tx, false)

function recovering(tx: Tx, now: boolean): void {
  const connection = tx.state.view.connection
  if ((connection.recovering ?? false) === now) return
  emit(tx, { op: 'connection', connection: { ...connection, recovering: now } })
}

function listingOf(pending: readonly string[], partial: boolean): Listing {
  return partial || pending.length > 0 ? 'partial' : 'complete'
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
  const listMeta = metaOf('ListSessionsResponse', answer, 'ai.localix/list')
  const cursor = listMeta?.cursor ?? null
  if (cursor) setConn(tx, { listCursor: cursor })
  const next = str(answer, 'nextCursor')
  const listing: Listing = next
    ? 'loading'
    : listingOf(listMeta?.pending ?? [], listMeta?.partial === true)
  if (!next) recovering(tx, false)
  if (page === 0) emit(tx, { op: 'sessions', rows, listing })
  else {
    for (const row of rows) emit(tx, { op: 'row', row })
    emit(tx, { op: 'sessions', rows: tx.state.view.sessions, listing })
  }
  openRoutedSessions(tx)
  if (next) call(tx, 'session/list', { cursor: next }, { kind: 'list', page: page + 1 })
}

type Change = (tx: Tx, change: Obj) => void

const upsert: Change = (tx, change) => {
  const row = rowOf(child(change, 'session'))
  if (!row) return log(tx, 'debug', 'a session change without its session')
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
    emit(tx, { op: 'row.remove', id })
    closeLocal(tx, id)
  },
}

function applyChange(tx: Tx, change: Obj): void {
  const op = str(change, 'op') ?? ''
  const handle = Object.hasOwn(CHANGES, op) ? CHANGES[op] : undefined
  if (!handle) return log(tx, 'debug', `an unknown session change '${op}'`)
  handle(tx, change)
  const cursor = str(change, 'cursor')
  if (cursor) setConn(tx, { listCursor: cursor })
}

export function onChanged(tx: Tx, params: unknown): void {
  const change = obj(params)
  if (change) applyChange(tx, change)
}

export function onPending(tx: Tx, params: unknown): void {
  const body = obj(params)
  const cursor = str(body, 'cursor')
  if (cursor) setConn(tx, { listCursor: cursor })
  for (const failed of list(body, 'failed')) {
    const level = failed['code'] === -32601 ? 'debug' : 'warn'
    log(
      tx,
      level,
      `the sessions of ${str(failed, 'harness') ?? '?'} could not be read: ${str(failed, 'message') ?? ''}`,
    )
  }
  const listing = listingOf(strings(body, 'pending'), false)
  emit(tx, { op: 'sessions', rows: tx.state.view.sessions, listing })
}

/** The catch-up failed: its cursor is let go and the list read whole, which ends the recovery. */
export function onSinceFailed(tx: Tx): void {
  setConn(tx, { listCursor: null })
  call(tx, 'session/list', {}, { kind: 'list', page: 0 })
}

export function onSince(tx: Tx, result: unknown): void {
  const answer = obj(result)
  if (answer?.['reset'] === true) {
    setConn(tx, { listCursor: null })
    return requestList(tx)
  }
  for (const change of list(answer, 'changes')) applyChange(tx, change)
  const cursor = str(answer, 'cursor')
  if (cursor) setConn(tx, { listCursor: cursor })
  recovering(tx, false)
  const listing = listingOf(strings(answer, 'pending'), false)
  emit(tx, { op: 'sessions', rows: tx.state.view.sessions, listing })
}

export function onHarnesses(tx: Tx, params: unknown): void {
  const harnesses = harnessViews(list(obj(params), 'harnesses'))
  harnessesChanged(tx, harnesses)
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
