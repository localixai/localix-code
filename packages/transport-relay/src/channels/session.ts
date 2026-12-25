/**
 * One stream's channels (localixd `docs/channels.md`, "A channel's life", "Credit", "Order"), as
 * the daemon's `crates/channels` keeps them: which are open, each direction's credit, a record's
 * body read into events, and what the next record carries (control frames first, then every
 * interactive channel's data before a bulk one's, one frame each in turn). Pure: no platform.
 */
import { joined } from '../protocol/bytes.ts'
import { type ByKind, byKind } from './by-kind.ts'
import {
  DATA_MOST,
  type Frame,
  HEADER,
  PING,
  ProtocolError,
  readFrame,
  writeFrame,
} from './frame.ts'

const RECORD_BODY = 65_519
export const INITIAL_WINDOW = 262_144
const CHANNELS_MOST = 256

export type Role = 'device' | 'machine'
export type ChannelClass = 'interactive' | 'bulk'

export type Event =
  | {
      readonly kind: 'opened'
      readonly id: number
      readonly service: string
      readonly params: Uint8Array
    }
  | { readonly kind: 'accepted'; readonly id: number; readonly params: Uint8Array }
  | { readonly kind: 'closed'; readonly id: number; readonly code: number; readonly reason: string }
  | { readonly kind: 'data'; readonly id: number; readonly bytes: Uint8Array }
  | { readonly kind: 'ended'; readonly id: number }
  | { readonly kind: 'goaway' }
  | { readonly kind: 'pong'; readonly bytes: Uint8Array }

interface Channel {
  readonly mine: boolean
  answered: boolean
  klass: ChannelClass
  pending: Uint8Array[]
  pendingBytes: number
  credit: number
  ending: boolean
  ended: boolean
  window: number
  /** Taken and not granted back yet; below zero, as many of those taken next are not. */
  taken: number
  heardEnd: boolean
}

const fresh = (mine: boolean, klass: ChannelClass): Channel => ({
  mine,
  answered: false,
  klass,
  pending: [],
  pendingBytes: 0,
  credit: INITIAL_WINDOW,
  ending: false,
  ended: false,
  window: INITIAL_WINDOW,
  taken: 0,
  heardEnd: false,
})

const ready = (c: Channel) =>
  !c.ended && ((c.pendingBytes > 0 && c.credit > 0) || (c.ending && c.pendingBytes === 0))

export class Session {
  private readonly channels = new Map<number, Channel>()
  private readonly control: Uint8Array[] = []
  private nextMine: number
  private lastTheirs = 0
  private theirGoaway = false
  private readonly turn: Record<ChannelClass, number> = { interactive: 0, bulk: 0 }

  constructor(private readonly role: Role) {
    this.nextMine = role === 'device' ? 1 : 2
  }

  open(service: string, params: Uint8Array, klass: ChannelClass): number {
    if (this.theirGoaway) throw new Error('the other side is going away')
    if (this.channels.size >= CHANNELS_MOST) throw new Error('too many channels are open')
    const id = this.nextMine
    this.queue({ kind: 'open', id, service, params })
    this.nextMine += 2
    this.channels.set(id, fresh(true, klass))
    return id
  }

  accept(id: number, params: Uint8Array, klass: ChannelClass): void {
    const channel = this.unanswered(id)
    this.queue({ kind: 'accept', id, params })
    channel.answered = true
    channel.klass = klass
  }

  reject(id: number, code: number, reason: string): void {
    this.unanswered(id)
    this.queue({ kind: 'reject', id, code, reason })
    this.channels.delete(id)
  }

  send(id: number, bytes: Uint8Array): void {
    const channel = this.channels.get(id)
    if (!channel || channel.ending) throw new Error('no such channel')
    channel.pending.push(bytes)
    channel.pendingBytes += bytes.length
  }

  /** How many bytes of channel `id` wait to go; the other side grants room as it takes them. */
  left(id: number): number {
    return this.channels.get(id)?.pendingBytes ?? 0
  }

  end(id: number): void {
    const channel = this.channels.get(id)
    if (!channel || channel.ending) throw new Error('no such channel')
    channel.ending = true
  }

  reset(id: number, code: number, reason: string): void {
    if (!this.channels.has(id)) return
    this.queue({ kind: 'reset', id, code, reason })
    this.channels.delete(id)
  }

  /** The service took `bytes`: granted back once a quarter of the window is taken. */
  consumed(id: number, bytes: number): void {
    const channel = this.channels.get(id)
    if (!channel || channel.heardEnd) return
    channel.taken += bytes
    if (channel.taken < INITIAL_WINDOW / 4) return
    const grant = Math.min(channel.taken, 0xffffffff)
    channel.taken -= grant
    this.grant(channel, id, grant)
  }

  /** Lets the other side send `bytes` more on channel `id` than are taken here, its window wider by
   *  as much from now on; below zero, that many fewer are granted back, so it narrows again. */
  widen(id: number, bytes: number): void {
    const channel = this.channels.get(id)
    if (!channel || channel.heardEnd) return
    const owed = bytes < 0 ? bytes : Math.min(bytes, Math.max(0, -channel.taken))
    channel.taken += owed
    if (bytes > owed) this.grant(channel, id, bytes - owed)
  }

  private grant(channel: Channel, id: number, bytes: number): void {
    channel.window += bytes
    this.queue({ kind: 'credit', id, bytes })
  }

  ping(bytes: Uint8Array): void {
    this.queue({ kind: 'ping', bytes })
  }

  /** The events of one record's body; throws `ProtocolError` when it breaks the protocol. */
  receive(body: Uint8Array): Event[] {
    if (body.length === 0) throw new ProtocolError('a record with no frame')
    const events: Event[] = []
    let rest = body
    while (rest.length > 0) {
      const read = readFrame(rest)
      rest = read.rest
      const event = byKind(this.takers, read.frame)
      if (event) events.push(event)
    }
    return events
  }

  /** The next record's body to seal and send; null when nothing is ready. */
  nextRecord(): Uint8Array | null {
    const parts: Uint8Array[] = []
    let size = 0
    while (this.control.length > 0 && size + (this.control[0]?.length ?? 0) <= RECORD_BODY) {
      const frame = this.control.shift() as Uint8Array
      parts.push(frame)
      size += frame.length
      // A ping ends its record: its answer then comes alone, before what the next one lets go.
      if (frame[0] === PING) return joined(parts)
    }
    for (const klass of ['interactive', 'bulk'] as const) {
      for (
        let id = this.nextReady(klass);
        id !== null && RECORD_BODY - size > HEADER;
        id = this.nextReady(klass)
      ) {
        size += this.sendSome(id, RECORD_BODY - size, parts)
      }
    }
    return parts.length === 0 ? null : joined(parts)
  }

  private sendSome(id: number, room: number, parts: Uint8Array[]): number {
    const channel = this.channels.get(id) as Channel
    this.turn[channel.klass] = id
    let used = 0
    const take = Math.min(channel.pendingBytes, channel.credit, DATA_MOST, room - HEADER)
    if (take > 0) {
      const bytes = takeBytes(channel, take)
      const frame = writeFrame({ kind: 'data', id, bytes })
      parts.push(frame)
      used += frame.length
      channel.credit -= take
    }
    if (channel.ending && channel.pendingBytes === 0 && room - used >= HEADER) {
      const frame = writeFrame({ kind: 'end', id })
      parts.push(frame)
      used += frame.length
      channel.ended = true
      if (channel.heardEnd) this.channels.delete(id)
    }
    return used
  }

  private nextReady(klass: ChannelClass): number | null {
    const ids = [...this.channels.keys()].toSorted((a, b) => a - b)
    const fits = (id: number) => {
      const channel = this.channels.get(id) as Channel
      return channel.klass === klass && ready(channel)
    }
    const after = this.turn[klass]
    return (
      ids.find((id) => id > after && fits(id)) ?? ids.find((id) => id <= after && fits(id)) ?? null
    )
  }

  /** What each frame does to the stream, and the event it comes to. */
  private readonly takers: ByKind<Frame, Event | null> = {
    open: (frame) => this.opened(frame.id, frame.service, frame.params),
    goaway: () => {
      this.theirGoaway = true
      return { kind: 'goaway' }
    },
    ping: (frame) => {
      this.queue({ kind: 'pong', bytes: frame.bytes })
      return null
    },
    pong: (frame) => ({ kind: 'pong', bytes: frame.bytes }),
    accept: (frame) =>
      this.on(frame.id, (channel) => {
        this.answered(channel, frame.id)
        return { kind: 'accepted', id: frame.id, params: frame.params }
      }),
    reject: (frame) =>
      this.on(frame.id, (channel) => {
        this.answered(channel, frame.id)
        this.channels.delete(frame.id)
        return { kind: 'closed', id: frame.id, code: frame.code, reason: frame.reason }
      }),
    data: (frame) =>
      this.on(frame.id, (channel) => {
        if (channel.heardEnd)
          throw new ProtocolError(`channel ${String(frame.id)} sent after its end`)
        if (frame.bytes.length > channel.window)
          throw new ProtocolError(`channel ${String(frame.id)} sent past its credit`)
        channel.window -= frame.bytes.length
        return { kind: 'data', id: frame.id, bytes: frame.bytes.slice() }
      }),
    credit: (frame) =>
      this.on(frame.id, (channel) => {
        channel.credit += frame.bytes
        return null
      }),
    end: (frame) =>
      this.on(frame.id, (channel) => {
        if (channel.heardEnd)
          throw new ProtocolError(`channel ${String(frame.id)} sent after its end`)
        channel.heardEnd = true
        if (channel.ended) this.channels.delete(frame.id)
        return { kind: 'ended', id: frame.id }
      }),
    reset: (frame) =>
      this.on(frame.id, () => {
        this.channels.delete(frame.id)
        return { kind: 'closed', id: frame.id, code: frame.code, reason: frame.reason }
      }),
  }

  /** A frame of channel `id`: `then` with the channel while it is open; none when it closed. */
  private on(id: number, then: (channel: Channel) => Event | null): Event | null {
    const channel = this.channels.get(id)
    return channel ? then(channel) : this.gone(id)
  }

  private opened(id: number, service: string, params: Uint8Array): Event | null {
    const theirs = this.role === 'device' ? id % 2 === 0 : id % 2 === 1
    if (!theirs || id <= this.lastTheirs)
      throw new ProtocolError(`channel ${String(id)} cannot be opened by that side now`)
    this.lastTheirs = id
    if (this.channels.size >= CHANNELS_MOST) {
      this.queue({ kind: 'reject', id, code: 429, reason: 'too many channels' })
      return null
    }
    this.channels.set(id, fresh(false, 'bulk'))
    return { kind: 'opened', id, service, params: params.slice() }
  }

  private gone(id: number): null {
    const mine = this.role === 'device' ? id % 2 === 1 : id % 2 === 0
    if (mine ? id < this.nextMine : id <= this.lastTheirs) return null
    throw new ProtocolError(`channel ${String(id)} was never opened`)
  }

  private answered(channel: Channel, id: number): void {
    if (!channel.mine || channel.answered)
      throw new ProtocolError(`channel ${String(id)} was answered twice or by its opener`)
    channel.answered = true
  }

  private unanswered(id: number): Channel {
    const channel = this.channels.get(id)
    if (!channel || channel.mine || channel.answered) throw new Error('no such channel')
    return channel
  }

  private queue(frame: Frame): void {
    this.control.push(writeFrame(frame))
  }
}

/** The first `count` bytes a channel was given, taken out of it. */
function takeBytes(channel: Channel, count: number): Uint8Array {
  const out = new Uint8Array(count)
  let at = 0
  while (at < count) {
    const head = channel.pending[0] as Uint8Array
    const part = Math.min(head.length, count - at)
    out.set(head.subarray(0, part), at)
    at += part
    if (part === head.length) channel.pending.shift()
    else channel.pending[0] = head.subarray(part)
  }
  channel.pendingBytes -= count
  return out
}
