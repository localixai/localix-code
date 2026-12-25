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
  ToolItem,
  ViewId,
  ViewOp,
} from '@localix-code/contracts'
import { itemId } from '@localix-code/contracts'
import type {
  AgentNotifications,
  AgentRequests,
  McpServer,
  ParamsOf,
  RpcId,
} from '@localix-ai/localixd-sdk'
import { apply } from '@localix-code/view'

import type { Effect, LogLevel } from './api.ts'
import type { CallMethod, DaemonCall, DaemonTell } from './link.ts'
import type { Conn } from './conn.ts'
import type { CoreState, Live, Tag } from './state.ts'

export interface Tx {
  state: CoreState
  readonly effects: Effect[]
  readonly ops: ViewOp[]
  readonly now: number
  workDirty: boolean
}

export function begin(state: CoreState, now: number): Tx {
  return { state, effects: [], ops: [], now, workDirty: false }
}

const isPureMarkdownAppend = (op: ViewOp): boolean =>
  op.op === 'item.append' && op.terminal === null

export function emit(tx: Tx, op: ViewOp): void {
  tx.state = { ...tx.state, view: apply(tx.state.view, op) }
  tx.ops.push(op)
  if (!isPureMarkdownAppend(op)) tx.workDirty = true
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

/**
 * The MCP servers the host set, for the request of chat `chat` (its id, or the key a new chat is
 * made under). A server this client serves itself (`acp`) is declared once per chat, its id
 * carrying the chat's (`<id>/<chat>`): the daemon relays each call under the id it was declared
 * with, so the host knows which chat's agent calls, and grants each chat its own tools.
 */
export function mcpServers(tx: Tx, chat: string): McpServer[] {
  return tx.state.mcp.map((server) =>
    'serverId' in server && typeof server.serverId === 'string'
      ? { ...server, serverId: `${server.serverId}/${chat}` }
      : server,
  )
}

/**
 * The MCP servers a chat is read with (its transcript taken for another chat's prompt): the
 * host's, but none it serves itself (`acp`). A read serves the chat nothing, and declaring a server
 * would take over its route from the client that serves the chat's tools (the daemon routes each
 * to the connection that declared it last; a resume naming none keeps the chat's own).
 */
export function readServers(tx: Tx): McpServer[] {
  return tx.state.mcp.filter(
    (server) => !('serverId' in server && typeof server.serverId === 'string'),
  )
}

/** Whether the host serves tools of its own to its chats (`acp` servers). */
export const servesTools = (tx: Pick<Tx, 'state'>): boolean =>
  tx.state.mcp.some((server) => 'serverId' in server && typeof server.serverId === 'string')

export function effect(tx: Tx, next: Effect): void {
  tx.effects.push(next)
}

export function log(tx: Tx, level: LogLevel, text: string): void {
  tx.effects.push({ kind: 'log', level, text })
}

/** Sends a request; its answer is handled by the entry for `tag`'s kind (`incoming.ts`). */
export function call<M extends CallMethod>(
  tx: Tx,
  method: M,
  params: ParamsOf<AgentRequests[M]>,
  tag: Tag,
): void {
  const { next, pending } = tx.state.calls
  tx.state = { ...tx.state, calls: { next: next + 1, pending: { ...pending, [next]: tag } } }
  // A method and its own params: the union's member for `M`, which TS cannot pick for a generic.
  const request = { method, params } as DaemonCall
  tx.effects.push({ kind: 'call', call: next, ...request })
  if (PERSONS.has(method)) said(tx)
}

/** What the person says or does that the machine answers at once: with nothing heard after it, the
 *  connection is asked whether it lives (`due.ts`). */
const PERSONS: ReadonlySet<string> = new Set([
  'session/prompt',
  '_ai.localix/queue/put',
  'session/cancel',
])

/** The person said something: with nothing heard after it, the connection is asked. */
export function said(tx: Tx): void {
  if (tx.state.conn.greeted && tx.state.conn.saidAt === null) setConn(tx, { saidAt: tx.now })
}

/** The tag of the request numbered `id`, taken out of those waiting; null when none waits. */
export function settle(tx: Tx, id: number): Tag | null {
  const { next, pending } = tx.state.calls
  const tag = pending[id]
  if (tag === undefined) return null
  const { [id]: _done, ...rest } = pending
  tx.state = { ...tx.state, calls: { next, pending: rest } }
  return tag
}

/** The number of the first request waiting whose tag `matches`; null when none does. */
export function waitingCall(tx: Tx, matches: (tag: Tag) => boolean): number | null {
  const found = Object.entries(tx.state.calls.pending).find(([, tag]) => matches(tag))
  return found ? Number(found[0]) : null
}

/** Forgets every request waiting: the process they were sent to is gone and answers none. */
export function forgetCalls(tx: Tx): void {
  tx.state = { ...tx.state, calls: { next: tx.state.calls.next, pending: {} } }
}

export function tell<M extends keyof AgentNotifications>(
  tx: Tx,
  method: M,
  params: AgentNotifications[M],
): void {
  const note = { method, params } as DaemonTell
  tx.effects.push({ kind: 'tell', ...note })
  if (PERSONS.has(method)) said(tx)
}

export function reply(tx: Tx, ask: RpcId, result: unknown): void {
  tx.effects.push({ kind: 'reply', ask, result })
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
  tx.workDirty = true
}

/**
 * The cursor of the update just folded, kept. Unlike `setLive` it leaves `workDirty` as it is:
 * neither the sessions' work (`refreshWork`) nor what is kept and shown outside (`report`) reads
 * the cursor, and every live update brings one, a streamed word's included.
 */
export function keepCursor(tx: Tx, id: SessionId, cursor: string): void {
  const live = tx.state.live[id]
  if (!live) return
  tx.state = { ...tx.state, live: { ...tx.state.live, [id]: { ...live, cursor } } }
}

/** The questions of every chat but `id`. */
export function asksBut(state: CoreState, id: SessionId): CoreState['asks'] {
  return Object.fromEntries(
    Object.entries(state.asks).filter(([, ask]) => ask.session !== id),
  ) as CoreState['asks']
}

export function meta(tx: Tx, id: SessionId, change: Partial<SessionMeta>): void {
  if (tx.state.view.open[id]) emit(tx, { op: 'session.meta', id, meta: change })
}

export function findItem(tx: Tx, session: SessionId, id: ItemId): Item | undefined {
  const items = tx.state.view.open[session]?.items
  if (!items) return undefined
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]
    if (item?.id === id) return item
  }
  return undefined
}

/** The tool call `id` of the session; null when there is none. */
export function findTool(tx: Tx, session: SessionId, id: ItemId): ToolItem | null {
  const item = findItem(tx, session, id)
  return item && 'tool' in item ? item : null
}

export function put(tx: Tx, session: SessionId, item: Item): void {
  emit(tx, { op: 'item.put', session, item })
}

/** The next number of the core's one count (a read's, a review's, a terminal's opening). */
export function nextSeq(tx: Tx): number {
  const seq = tx.state.seq
  tx.state = { ...tx.state, seq: seq + 1 }
  return seq
}

/** An id of the core's own, unique in this run (`notice:3`). */
export const makeId = (tx: Tx, prefix: string): ItemId => own(itemId, `${prefix}:${nextSeq(tx)}`)

/**
 * A brand for an id the core makes from a non-empty prefix: the constructor refuses only an
 * empty string, so this never throws for one (S7: brands come only from their constructors).
 */
export function own<T>(make: (raw: string) => T | null, raw: string): T {
  const id = make(raw)
  if (id === null) throw new Error(`an id the core made is empty: '${raw}'`)
  return id
}
