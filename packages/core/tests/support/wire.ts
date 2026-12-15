/**
 * The daemon's side of the host, for the tests: a JSON-RPC message as the daemon writes it turned
 * into the event the host feeds the core, decoded by the SDK's own decoders as its peer and
 * `connect` decode it, and the core's effects turned back into the messages the peer writes.
 * What the peer answers by itself (a method this client has no handler for, params that do not
 * fit) comes back as the peer's own refusal, which the driver keeps beside the core's effects.
 */
import type { Decoded, Decoder, InitializeResponse, RpcId } from '@localix-ai/localixd-sdk'
import { checkInitialize, decoders, PeerError } from '@localix-ai/localixd-sdk'

import type { Effect, HostEvent } from '../../src/api.ts'
import type { DaemonAsk, DaemonNote } from '../../src/link.ts'
import { ASK_METHODS, callErrorOf, NOTE_METHODS } from '../../src/link.ts'

/** A JSON-RPC message as either side writes it. */
export interface Wire {
  readonly jsonrpc?: string
  readonly id?: RpcId
  readonly method?: string
  readonly params?: Record<string, unknown>
  readonly result?: unknown
  readonly error?: { readonly code: number; readonly message?: string; readonly data?: unknown }
}

/** The SDK's own refusal of a request the core cannot take (an unknown method, params that do
 *  not decode): written back as it is, never the core's. */
interface PeerRefusal {
  readonly kind: 'peer.refuse'
  readonly ask: RpcId
  readonly error: { readonly code: number; readonly message: string; readonly data: null }
}

/** What the driver keeps of what was written: the core's effects and the peer's refusals. */
export type Out = Effect | PeerRefusal

/** What one message from the daemon is to the host: events to feed, or the peer's own answer. */
export type Received = { readonly feed: HostEvent | null } | { readonly refuse: PeerRefusal }

const decoded = (decode: Decoder<unknown> | undefined, input: unknown): Decoded<unknown> =>
  decode ? decode(input) : { ok: true, value: input }

const refusal = (ask: RpcId, code: number, message: string): Received => ({
  refuse: { kind: 'peer.refuse', ask, error: { code, message, data: null } },
})

function asked(id: RpcId, name: string, params: unknown): Received {
  const method = ASK_METHODS.find((each) => each === name)
  if (method === undefined) return refusal(id, -32601, `Method not found: ${name}`)
  const read = decoded(decoders['client']?.requests?.[method]?.params, params)
  if (!read.ok) return refusal(id, -32602, `Invalid params at ${read.error.path || '/'}`)
  const request = { method, params: read.value } as DaemonAsk
  return { feed: { kind: 'asked', ask: id, request } }
}

function notified(name: string, params: Record<string, unknown> | undefined): Received {
  if (name === '$/cancel_request') {
    const ask = params?.['requestId']
    const id = typeof ask === 'number' || typeof ask === 'string' ? ask : null
    return { feed: id === null ? null : { kind: 'withdrawn', ask: id } }
  }
  const method = NOTE_METHODS.find((each) => each === name)
  if (method === undefined) return { feed: null }
  const decode = params === undefined ? undefined : decoders['client']?.notifications?.[method]
  const read = decoded(decode, params)
  if (!read.ok) throw new Error(`${name} does not fit at ${read.error.path}: ${read.error.message}`)
  const note = { method, params: read.value } as DaemonNote
  return { feed: { kind: 'notified', note } }
}

/** The answer to the request `id`, which the core sent as `method`. */
export function answered(id: number, method: string, message: Wire): HostEvent {
  if (message.error) {
    const { code, message: text = '', data = null } = message.error
    return { kind: 'error', call: id, error: { code, message: text, data } }
  }
  const read = decoded(decoders['agent']?.requests?.[method]?.result, message.result)
  if (read.ok) return { kind: 'result', call: id, result: read.value }
  const error = callErrorOf(new PeerError(method, { kind: 'decode', error: read.error }))
  if (error === null) throw new Error('a result that does not fit is always told')
  return { kind: 'error', call: id, error }
}

/** A request or a notification from the daemon. */
export function received(message: Wire): Received {
  if (message.method === undefined) throw new Error('an answer goes through `answered`')
  if (message.id !== undefined) return asked(message.id, message.method, message.params)
  return notified(message.method, message.params)
}

/** What `connect` gives for this `initialize` answer: decoded, then judged by the SDK. */
export function greeted(result: unknown): HostEvent {
  const read = decoded(decoders['agent']?.requests?.['initialize']?.result, result)
  if (!read.ok) {
    const error = new PeerError('initialize', { kind: 'decode', error: read.error })
    return { kind: 'refused', failure: { kind: 'peer', error } }
  }
  const answer = read.value as InitializeResponse
  const verdict = checkInitialize(answer)
  return verdict.ok ? { kind: 'connected', answer } : { kind: 'refused', failure: verdict.failure }
}

/** A method's params, read by the tests as a record. */
const as = (params: unknown): Record<string, unknown> => params as Record<string, unknown>

/** The message the peer writes for an effect that sends one; null for the others. */
export function written(effect: Out): Wire | null {
  const by: { readonly [K in Out['kind']]?: (effect: Extract<Out, { kind: K }>) => Wire } = {
    call: (sent): Wire => ({
      jsonrpc: '2.0',
      id: sent.call,
      method: sent.method,
      params: as(sent.params),
    }),
    tell: (sent): Wire => ({ jsonrpc: '2.0', method: sent.method, params: as(sent.params) }),
    // The SDK gives a request up as ACP has it: `$/cancel_request` naming its id.
    abandon: ({ call }): Wire => ({
      jsonrpc: '2.0',
      method: '$/cancel_request',
      params: { requestId: call },
    }),
    reply: ({ ask, result }) => ({ jsonrpc: '2.0', id: ask, result }),
    'peer.refuse': ({ ask, error }) => ({ jsonrpc: '2.0', id: ask, error }),
  }
  const write = by[effect.kind] as ((effect: Out) => Wire) | undefined
  return write ? write(effect) : null
}
