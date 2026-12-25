/**
 * The `acp` channel a device opens (localixd `docs/channels.md`, "The handshake"; the daemon's
 * `crates/channels/src/dialled.rs`): its `OPEN` and first message are message 1's payload of `IK`,
 * the machine's `ACCEPT` message 2's; then each message the client sends is one message of the
 * channel and each message of it one back. A machine sends its terminals' frames on a
 * `terminals` channel of its own, so they never wait behind a long answer: it is accepted at once
 * and its messages are the client's as well. A device opens byte streams after (`tcp`, a port of
 * the machine; `files`, a file's bytes), each answered `accepted` or `closed`. Pure but for the
 * deflate the crypto port does.
 */
import type { Crypto } from '../crypto/port.ts'
import { MessageReader, writeMessage } from './message.ts'
import { type ByKind, byKind } from './by-kind.ts'
import { type Event, Session } from './session.ts'

/** The machine's answer did not accept the channel. */
class Unanswered extends Error {}

export type Heard =
  | { readonly kind: 'message'; readonly body: Uint8Array }
  | { readonly kind: 'ended' }
  /** A byte stream this side opened is served, with the service's answer. */
  | { readonly kind: 'accepted'; readonly id: number; readonly params: Uint8Array }
  /** Bytes of a byte stream: say when they are taken with `taken`. */
  | { readonly kind: 'bytes'; readonly id: number; readonly bytes: Uint8Array }
  /** The machine sends no more on a byte stream. */
  | { readonly kind: 'done'; readonly id: number }
  /** A byte stream is gone, refused or reset. */
  | { readonly kind: 'closed'; readonly id: number; readonly code: number; readonly reason: string }
  /** The machine answered the `ping` of these eight bytes. */
  | { readonly kind: 'pong'; readonly bytes: Uint8Array }

export class Dialled {
  private readonly session = new Session('device')
  private readonly reader: MessageReader
  private readonly acp: number
  /** The machine's `terminals` channel and its messages, once it opened one. */
  private terminals: { id: number; reader: MessageReader } | null = null

  private constructor(
    private readonly crypto: Crypto,
    params: Uint8Array,
  ) {
    this.reader = new MessageReader(crypto)
    this.acp = this.session.open('acp', params, 'interactive')
  }

  /** Opens the channel with `params`, `first` and what goes `ahead` with it: the channel and
   *  message 1's payload. */
  static async open(
    crypto: Crypto,
    params: Uint8Array,
    first: Uint8Array,
    ahead: readonly Uint8Array[] = [],
  ): Promise<{ dialled: Dialled; payload: Uint8Array }> {
    const dialled = new Dialled(crypto, params)
    for (const body of [first, ...ahead]) await dialled.send(body)
    return { dialled, payload: dialled.nextRecord() ?? new Uint8Array(0) }
  }

  /** The machine's params from message 2's payload, once it accepted the channel. */
  answered(payload: Uint8Array): Uint8Array {
    if (payload.length === 0 || payload[0] === 0x7b)
      throw new Unanswered('the machine speaks the version before channels: update localixd on it')
    const [first] = this.session.receive(payload)
    const params = first ? byKind(this.answers, first) : null
    if (params === null) throw new Unanswered('the machine did not answer its channel')
    return params
  }

  /** Sends one message of the client's. */
  async send(body: Uint8Array): Promise<void> {
    this.session.send(this.acp, await writeMessage(this.crypto, body, true))
  }

  /** How many bytes of the client's messages wait to go to the machine. */
  left(): number {
    return this.session.left(this.acp)
  }

  /** Opens a byte stream to `service` (a port: `tcp`, `{"port": N}`); its id, answered later. */
  openStream(service: string, params: Uint8Array): number {
    return this.session.open(service, params, 'bulk')
  }

  /** Sends `bytes` on byte stream `id`. */
  sendBytes(id: number, bytes: Uint8Array): void {
    this.session.send(id, bytes)
  }

  /** Ends this side's sending on byte stream `id`. */
  endStream(id: number): void {
    this.session.end(id)
  }

  /** Lets byte stream `id` go at once, both ways. */
  dropStream(id: number): void {
    this.session.reset(id, 0, '')
  }

  /** How many bytes sent on byte stream `id` wait to go. */
  leftOn(id: number): number {
    return this.session.left(id)
  }

  /** The device took `bytes` of byte stream `id`: they are granted back. */
  taken(id: number, bytes: number): void {
    this.session.consumed(id, bytes)
  }

  /** Lets the machine send `bytes` more of byte stream `id` than are taken. */
  grant(id: number, bytes: number): void {
    this.session.widen(id, bytes)
  }

  /** Lets the machine send `bytes` more of its answers at once than it may, for a link that is
   *  long; below zero, so many fewer again. */
  widen(bytes: number): void {
    this.session.widen(this.acp, bytes)
  }

  /** Asks the machine something it answers at once, by the same eight `bytes`. */
  ping(bytes: Uint8Array): void {
    this.session.ping(bytes)
  }

  /** The next record's body to seal and send; null when nothing waits. */
  nextRecord(): Uint8Array | null {
    return this.session.nextRecord()
  }

  /** What one record's body brought the client, in order. */
  async receive(body: Uint8Array): Promise<Heard[]> {
    const heard: Heard[] = []
    for (const event of this.session.receive(body)) heard.push(...(await byKind(this.heard, event)))
    return heard
  }

  /** The machine's answer to the `acp` channel: its params once accepted; null for anything else. */
  private readonly answers: ByKind<Event, Uint8Array | null> = {
    accepted: (event) => (event.id === this.acp ? event.params : null),
    closed: (event) => {
      throw new Unanswered(
        `the machine refused the channel (${String(event.code)} ${event.reason})`,
      )
    },
    opened: () => null,
    data: () => null,
    ended: () => null,
    goaway: () => null,
    pong: () => null,
  }

  /** What each event of the session comes to for the client. */
  private readonly heard: ByKind<Event, Heard[] | Promise<Heard[]>> = {
    data: (event) => this.data(event.id, event.bytes),
    opened: (event) => {
      if (event.service === 'terminals' && this.terminals === null) {
        this.session.accept(event.id, new Uint8Array(0), 'interactive')
        this.terminals = { id: event.id, reader: new MessageReader(this.crypto) }
      } else this.session.reject(event.id, 404, 'no such service')
      return []
    },
    accepted: (event) =>
      event.id === this.acp ? [] : [{ kind: 'accepted', id: event.id, params: event.params }],
    ended: (event) => [event.id === this.acp ? { kind: 'ended' } : { kind: 'done', id: event.id }],
    closed: (event) => [
      event.id === this.acp
        ? { kind: 'ended' }
        : { kind: 'closed', id: event.id, code: event.code, reason: event.reason },
    ],
    goaway: () => [],
    pong: (event) => [{ kind: 'pong', bytes: event.bytes }],
  }

  /** Bytes of a channel: messages of `acp` or `terminals`, or a byte stream's own. */
  private async data(id: number, bytes: Uint8Array): Promise<Heard[]> {
    const reader =
      id === this.acp ? this.reader : id === this.terminals?.id ? this.terminals.reader : null
    if (reader === null) return [{ kind: 'bytes', id, bytes }]
    this.session.consumed(id, bytes.length)
    return (await reader.take(bytes)).map((message) => ({ kind: 'message', body: message }))
  }
}

/** A message that is not UTF-8 throws, and the stream it came on ends. */
const UTF8 = new TextDecoder('utf-8', { fatal: true })

/** The texts of the messages among `heard`, for the client's lines. */
const TEXTS: ByKind<Heard, string[]> = {
  message: (one) => [UTF8.decode(one.body)],
  ended: () => [],
  accepted: () => [],
  bytes: () => [],
  done: () => [],
  closed: () => [],
  pong: () => [],
}

/** The client's lines among what was heard. */
export const linesOf = (heard: readonly Heard[]): string[] =>
  heard.flatMap((one) => byKind(TEXTS, one))
