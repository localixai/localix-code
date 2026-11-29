/**
 * A JSON-RPC 2.0 peer as a value: the next id to give and the requests waiting for an answer,
 * each remembering its method and an opaque tag its owner chose. Sending gives the line to write;
 * receiving a line gives one closed union, so the owner never touches raw JSON-RPC (LS-TS-3).
 */

/** An id as the other side may send it; ours are always numbers. */
export type RequestId = number | string

export interface RpcError {
  readonly code: number
  readonly message: string
  readonly data: unknown
}

export interface Pending<T> {
  readonly method: string
  readonly tag: T
}

export interface Peer<T> {
  readonly next: number
  readonly pending: ReadonlyMap<number, Pending<T>>
}

export const INCOMING_KINDS = ['response', 'error', 'request', 'notification', 'invalid'] as const

export type Incoming<T> =
  | {
      readonly kind: 'response'
      readonly id: number
      readonly method: string
      readonly tag: T
      readonly result: unknown
    }
  | {
      readonly kind: 'error'
      readonly id: number
      readonly method: string
      readonly tag: T
      readonly error: RpcError
    }
  | {
      readonly kind: 'request'
      readonly id: RequestId
      readonly method: string
      readonly params: unknown
    }
  | { readonly kind: 'notification'; readonly method: string; readonly params: unknown }
  | { readonly kind: 'invalid'; readonly reason: string; readonly line: string }

export function createPeer<T>(): Peer<T> {
  return { next: 0, pending: new Map() }
}

/** The same peer with nothing waiting: the other side went away and will answer none. */
export function forgetPending<T>(peer: Peer<T>): Peer<T> {
  return { next: peer.next, pending: new Map() }
}

/** A request to send: the line, its id, and the peer that now waits for its answer. */
export function request<T>(
  peer: Peer<T>,
  method: string,
  params: unknown,
  tag: T,
): { readonly peer: Peer<T>; readonly id: number; readonly line: string } {
  const id = peer.next
  const pending = new Map(peer.pending)
  pending.set(id, { method, tag })
  const line = JSON.stringify({ jsonrpc: '2.0', id, method, params })
  return { peer: { next: id + 1, pending }, id, line }
}

export function notification(method: string, params: unknown): string {
  return JSON.stringify({ jsonrpc: '2.0', method, params })
}

/** The answer to a request the other side sent. */
export function result(id: RequestId, value: unknown): string {
  return JSON.stringify({ jsonrpc: '2.0', id, result: value })
}

export function failure(id: RequestId | null, error: RpcError): string {
  const body =
    error.data === undefined
      ? { code: error.code, message: error.message }
      : { code: error.code, message: error.message, data: error.data }
  return JSON.stringify({ jsonrpc: '2.0', id, error: body })
}

const isRecord = (input: unknown): input is Record<string, unknown> =>
  typeof input === 'object' && input !== null && !Array.isArray(input)

const isId = (input: unknown): input is RequestId =>
  (typeof input === 'number' && Number.isInteger(input)) || typeof input === 'string'

function errorOf(input: unknown): RpcError | null {
  if (!isRecord(input)) return null
  const { code, message, data } = input
  if (typeof code !== 'number' || typeof message !== 'string') return null
  return { code, message, data: data ?? null }
}

function parse(line: string): unknown {
  try {
    return JSON.parse(line) as unknown
  } catch {
    return undefined
  }
}

type Received<T> = { readonly peer: Peer<T>; readonly message: Incoming<T> }

function invalid<T>(peer: Peer<T>, reason: string, line: string): Received<T> {
  return { peer, message: { kind: 'invalid', reason, line } }
}

function answer<T>(peer: Peer<T>, message: Record<string, unknown>, line: string): Received<T> {
  const id = message['id']
  const pending = typeof id === 'number' ? peer.pending.get(id) : undefined
  if (typeof id !== 'number' || !pending) return invalid(peer, 'an answer to no request', line)
  const rest = new Map(peer.pending)
  rest.delete(id)
  const next = { next: peer.next, pending: rest }
  const { method, tag } = pending
  if ('error' in message) {
    const error = errorOf(message['error'])
    if (!error) return invalid(peer, 'an error that is no error object', line)
    return { peer: next, message: { kind: 'error', id, method, tag, error } }
  }
  if (!('result' in message)) return invalid(peer, 'an answer with no result or error', line)
  return { peer: next, message: { kind: 'response', id, method, tag, result: message['result'] } }
}

/** One line from the other side, as what it is. An answer settles exactly one pending request. */
export function receive<T>(peer: Peer<T>, line: string): Received<T> {
  const message = parse(line)
  if (message === undefined) return invalid(peer, 'not JSON', line)
  if (!isRecord(message)) return invalid(peer, 'not a JSON-RPC object', line)
  if (message['jsonrpc'] !== '2.0') return invalid(peer, 'not JSON-RPC 2.0', line)
  const method = message['method']
  const params = message['params'] ?? null
  if (typeof method === 'string') {
    const id = message['id']
    if (id === undefined) return { peer, message: { kind: 'notification', method, params } }
    if (!isId(id)) return invalid(peer, 'a request with an id that is no number or string', line)
    return { peer, message: { kind: 'request', id, method, params } }
  }
  if ('id' in message) return answer(peer, message, line)
  return invalid(peer, 'neither a request, a notification nor an answer', line)
}
