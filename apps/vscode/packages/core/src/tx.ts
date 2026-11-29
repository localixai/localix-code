/**
 * One step's transaction: the state as it changes, and the ops and effects the step gives. The
 * view state changes only through `emit`, which applies the op by the pages' own reducer and
 * queues it for every page (S11); a post to one page first flushes the queued ops, so each page
 * sees ops and its own messages in the order the core made them.
 */
import type {
  HostMessage,
  Item,
  ItemId,
  SessionId,
  SessionMeta,
  ViewId,
  ViewOp,
} from '@localix-acp/contracts'
import { itemId } from '@localix-acp/contracts'
import type { DaemonNotifications, DaemonRequests } from '@localix-acp/acp'
import type { RequestId, RpcError } from '@localix-acp/rpc'
import { failure, notification, request, result } from '@localix-acp/rpc'
import { apply } from '@localix-acp/view'

import type { Effect, LogLevel } from './api.ts'
import type { Conn, CoreState, Live, Tag } from './state.ts'

export interface Tx {
  state: CoreState
  readonly effects: Effect[]
  readonly ops: ViewOp[]
  readonly now: number
}

export function begin(state: CoreState, now: number): Tx {
  return { state, effects: [], ops: [], now }
}

export function emit(tx: Tx, op: ViewOp): void {
  tx.state = { ...tx.state, view: apply(tx.state.view, op) }
  tx.ops.push(op)
}

/** The queued ops, posted to every page. */
export function flush(tx: Tx): void {
  if (tx.ops.length === 0) return
  tx.effects.push({ kind: 'post', view: null, message: { type: 'ops', ops: tx.ops.splice(0) } })
}

export function post(tx: Tx, view: ViewId, message: HostMessage): void {
  flush(tx)
  tx.effects.push({ kind: 'post', view, message })
}

export function effect(tx: Tx, next: Effect): void {
  tx.effects.push(next)
}

export function log(tx: Tx, level: LogLevel, text: string): void {
  tx.effects.push({ kind: 'log', level, text })
}

export function call<M extends keyof DaemonRequests>(
  tx: Tx,
  method: M,
  params: DaemonRequests[M]['params'],
  tag: Tag,
): void {
  const sent = request(tx.state.peer, method, params, tag)
  tx.state = { ...tx.state, peer: sent.peer }
  tx.effects.push({ kind: 'send', line: sent.line })
}

export function tell<M extends keyof DaemonNotifications>(
  tx: Tx,
  method: M,
  params: DaemonNotifications[M],
): void {
  tx.effects.push({ kind: 'send', line: notification(method, params) })
}

export function reply(tx: Tx, id: RequestId, value: unknown): void {
  tx.effects.push({ kind: 'send', line: result(id, value) })
}

export function refuse(tx: Tx, id: RequestId, error: RpcError): void {
  tx.effects.push({ kind: 'send', line: failure(id, error) })
}

export function setConn(tx: Tx, change: Partial<Conn>): void {
  tx.state = { ...tx.state, conn: { ...tx.state.conn, ...change } }
}

export function liveOf(tx: Tx, id: SessionId): Live | undefined {
  return tx.state.live[id]
}

export function setLive(tx: Tx, id: SessionId, change: (live: Live) => Partial<Live>): void {
  const live = tx.state.live[id]
  if (!live) return
  tx.state = { ...tx.state, live: { ...tx.state.live, [id]: { ...live, ...change(live) } } }
}

export function meta(tx: Tx, id: SessionId, change: Partial<SessionMeta>): void {
  if (tx.state.view.open[id]) emit(tx, { op: 'session.meta', id, meta: change })
}

export function findItem(tx: Tx, session: SessionId, id: ItemId): Item | undefined {
  return tx.state.view.open[session]?.items.find((item) => item.id === id)
}

export function put(tx: Tx, session: SessionId, item: Item): void {
  emit(tx, { op: 'item.put', session, item })
}

/** An id of the core's own, unique in this run (`notice:3`). */
export function makeId(tx: Tx, prefix: string): ItemId {
  const seq = tx.state.seq
  tx.state = { ...tx.state, seq: seq + 1 }
  return own(itemId, `${prefix}:${seq}`)
}

/**
 * A brand for an id the core makes from a non-empty prefix: the constructor refuses only an
 * empty string, so this never throws for one (S7: brands come only from their constructors).
 */
export function own<T>(make: (raw: string) => T | null, raw: string): T {
  const id = make(raw)
  if (id === null) throw new Error(`an id the core made is empty: '${raw}'`)
  return id
}
