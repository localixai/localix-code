/**
 * The byte streams a device opens over one connection (localixd `docs/channels.md`, "Services"): a
 * port of the machine (`tcp`), a file of it (`files`), each opened by whoever holds this and carried
 * by the connection it was given to (`Target.streams`). One asked for before the connection stands
 * waits for it, with what is sent and granted on it; when the connection ends, every stream ends with
 * it. What waits to go on one is told as records leave, so its giver never runs ahead of the machine.
 */
import { utf8 } from '../protocol/bytes.ts'
import { type ByKind, byKind } from './by-kind.ts'
import type { Dialled, Heard } from './dialled.ts'

/** What a stream tells whoever opened it. `closed` comes once, last. */
export interface StreamHeard {
  /** The machine serves it: the service's answer, a JSON object's bytes, before any of its own. */
  readonly accepted?: (answer: Uint8Array) => void
  /** Bytes it gave: `taken` says they are used, and the machine may send as many more. */
  readonly bytes: (bytes: Uint8Array, taken: () => void) => void
  /** The machine sends no more. */
  readonly done: () => void
  /** The stream is gone: ended both ways (0), refused or reset, by the protocol's own code. */
  readonly closed: (code: number, reason: string) => void
  /** How many of the bytes sent on it still wait to go. */
  readonly left?: (bytes: number) => void
}

/** A stream opened: what goes to it. Nothing after its end or its close is sent. */
export interface ByteStream {
  readonly send: (bytes: Uint8Array) => void
  readonly end: () => void
  /** Lets the machine send so many bytes more than are taken. */
  readonly grant: (bytes: number) => void
  /** Lets the stream go at once, both ways. */
  readonly close: () => void
}

/** The connection a stream was on ended, or none came. */
export const STREAM_LOST = 4503

interface Open {
  readonly service: string
  readonly params: object
  readonly heard: StreamHeard
  id: number | null
  /** What was asked before the connection stood, in order. */
  early: Uint8Array[]
  granted: number
  ending: boolean
  heardDone: boolean
}

export class Streams {
  private dialled: Dialled | null = null
  private flush: () => void = () => undefined
  private readonly opened = new Set<Open>()
  /** Who waits for the answer to each ping, by its own number. */
  private readonly pinged = new Map<number, () => void>()
  private pings = 0
  private over = false

  /** `stood` runs as the connection stands, its streams open. */
  constructor(private readonly stood: () => void = () => undefined) {}

  /** The connection these are on ended: nothing opens here any more. */
  get ended(): boolean {
    return this.over
  }

  /** The connection stands: a stream opened now goes at once. */
  get standing(): boolean {
    return this.dialled !== null
  }

  /** Opens a stream to `service` of the machine, with its `params`. */
  open(service: string, params: object, heard: StreamHeard): ByteStream {
    const one: Open = {
      service,
      params,
      heard,
      id: null,
      early: [],
      granted: 0,
      ending: false,
      heardDone: false,
    }
    if (this.over) queueMicrotask(() => heard.closed(STREAM_LOST, 'the connection ended'))
    else {
      this.opened.add(one)
      this.begin(one)
    }
    return {
      send: (bytes) => {
        if (!this.opened.has(one) || one.ending || bytes.length === 0) return
        if (one.id === null) one.early.push(bytes)
        else this.dialled?.sendBytes(one.id, bytes)
        this.flush()
      },
      end: () => {
        if (!this.opened.has(one) || one.ending) return
        one.ending = true
        if (one.id !== null) this.dialled?.endStream(one.id)
        this.flush()
        this.settle(one)
      },
      grant: (bytes) => {
        if (!this.opened.has(one)) return
        if (one.id === null) one.granted += bytes
        else this.dialled?.grant(one.id, bytes)
        this.flush()
      },
      close: () => {
        if (!this.opened.delete(one)) return
        if (one.id !== null) this.dialled?.dropStream(one.id)
        this.flush()
      },
    }
  }

  /** Resolves once the machine answered, by its channels and not by any service: a round trip of the
   *  connection. Never, when the connection ends first. */
  ping(): Promise<void> {
    return new Promise((answered) => {
      if (this.dialled === null) return
      this.pings += 1
      this.pinged.set(this.pings, answered)
      const bytes = new Uint8Array(8)
      new DataView(bytes.buffer).setFloat64(0, this.pings)
      this.dialled.ping(bytes)
      this.flush()
    })
  }

  /** Lets the machine send `bytes` more of its answers at once; below zero, so many fewer again. */
  widen(bytes: number): void {
    this.dialled?.widen(bytes)
    this.flush()
  }

  /** The connection stands: the streams asked for open on it, and `flush` sends what waits. */
  attach(dialled: Dialled, flush: () => void): void {
    this.dialled = dialled
    this.flush = flush
    for (const one of this.opened) this.begin(one)
    flush()
    this.stood()
  }

  /** What the connection heard; what is not of a stream is nothing here. */
  hear(heard: Heard): void {
    byKind(this.hears, heard)
  }

  private readonly hears: ByKind<Heard, void> = {
    message: () => undefined,
    ended: () => undefined,
    accepted: ({ id, params }) => this.on(id, (one) => one.heard.accepted?.(params)),
    bytes: ({ id, bytes }) =>
      this.on(id, (one) =>
        one.heard.bytes(bytes, () => {
          this.dialled?.taken(id, bytes.length)
          this.flush()
        }),
      ),
    done: ({ id }) =>
      this.on(id, (one) => {
        one.heardDone = true
        one.heard.done()
        this.settle(one)
      }),
    closed: ({ id, code, reason }) => this.on(id, (one) => this.gone(one, code, reason)),
    pong: ({ bytes }) => {
      const number = new DataView(bytes.buffer, bytes.byteOffset).getFloat64(0)
      this.pinged.get(number)?.()
      this.pinged.delete(number)
    },
  }

  /** `then` with the stream opened as channel `id`; nothing for one already let go. */
  private on(id: number, then: (one: Open) => void): void {
    const one = [...this.opened].find((each) => each.id === id)
    if (one !== undefined) then(one)
  }

  /** Records left: each stream's giver hears what still waits. */
  sent(): void {
    for (const one of this.opened)
      if (one.id !== null) one.heard.left?.(this.dialled?.leftOn(one.id) ?? 0)
  }

  /** The connection ended, and every stream with it; one asked for later is refused. */
  drop(): void {
    this.over = true
    this.dialled = null
    this.flush = () => undefined
    for (const one of this.opened) this.gone(one, STREAM_LOST, 'the connection ended')
  }

  private begin(one: Open): void {
    if (this.dialled === null || one.id !== null) return
    try {
      one.id = this.dialled.openStream(one.service, utf8(JSON.stringify(one.params)))
    } catch (error) {
      // The connection holds as many channels as it may, or the machine is leaving.
      queueMicrotask(() => this.gone(one, 429, String(error)))
      return
    }
    for (const bytes of one.early.splice(0)) this.dialled.sendBytes(one.id, bytes)
    if (one.granted > 0) this.dialled.grant(one.id, one.granted)
    if (one.ending) this.dialled.endStream(one.id)
    this.flush()
  }

  /** Both ways ended: the stream is over. */
  private settle(one: Open): void {
    if (one.ending && one.heardDone) this.gone(one, 0, '')
  }

  private gone(one: Open, code: number, reason: string): void {
    if (this.opened.delete(one)) one.heard.closed(code, reason)
  }
}
