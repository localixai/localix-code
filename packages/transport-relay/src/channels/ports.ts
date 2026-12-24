/**
 * The ports of the machine a device reaches over one connection (localixd `docs/channels.md`,
 * "Ports"): each a byte stream of the `tcp` service, opened by whoever holds this and carried by
 * the connection it was given to (`Target.ports`). A port asked for before the connection stands
 * waits for it, with what is sent on it; when the connection ends, every port ends with it. What
 * waits to go on a port is told as records leave, so its giver never runs ahead of the machine.
 */
import { utf8 } from '../protocol/bytes.ts'
import { type ByKind, byKind } from './by-kind.ts'
import type { Dialled, Heard } from './dialled.ts'

/** What a port tells whoever opened it. `closed` comes once, last. */
export interface PortHeard {
  /** Bytes the port gave: `taken` says they are used, and the machine may send as many more. */
  readonly bytes: (bytes: Uint8Array, taken: () => void) => void
  /** The port sends no more. */
  readonly done: () => void
  /** The port is gone: ended both ways (0), refused or reset, by the protocol's own code. */
  readonly closed: (code: number, reason: string) => void
  /** How many of the bytes sent on it still wait to go. */
  readonly left: (bytes: number) => void
}

/** A port opened: what goes to it. Nothing after its end or its close is sent. */
export interface PortStream {
  readonly send: (bytes: Uint8Array) => void
  readonly end: () => void
  /** Lets the port go at once, both ways. */
  readonly close: () => void
}

/** The connection a port was on ended, or none came. */
export const PORT_LOST = 4503

interface Open {
  readonly port: number
  readonly heard: PortHeard
  id: number | null
  /** What was asked before the connection stood, in order. */
  early: Uint8Array[]
  ending: boolean
  heardDone: boolean
}

export class Ports {
  private dialled: Dialled | null = null
  private flush: () => void = () => undefined
  private readonly opened = new Set<Open>()
  private over = false

  /** The connection these are on ended: nothing opens here any more. */
  get ended(): boolean {
    return this.over
  }

  /** The connection stands: a port opened now goes at once. */
  get standing(): boolean {
    return this.dialled !== null
  }

  /** Opens port `port` of the machine's own loopback. */
  open(port: number, heard: PortHeard): PortStream {
    const one: Open = { port, heard, id: null, early: [], ending: false, heardDone: false }
    if (this.over) queueMicrotask(() => heard.closed(PORT_LOST, 'the connection ended'))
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
      close: () => {
        if (!this.opened.delete(one)) return
        if (one.id !== null) this.dialled?.dropStream(one.id)
        this.flush()
      },
    }
  }

  /** The connection stands: the ports asked for open on it, and `flush` sends what waits. */
  attach(dialled: Dialled, flush: () => void): void {
    this.dialled = dialled
    this.flush = flush
    for (const one of this.opened) this.begin(one)
    flush()
  }

  /** What the connection heard of a byte stream; anything else is not a port's. */
  hear(heard: Heard): void {
    byKind(this.hears, heard)
  }

  private readonly hears: ByKind<Heard, void> = {
    message: () => undefined,
    ended: () => undefined,
    accepted: () => undefined,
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
  }

  /** `then` with the port opened as stream `id`; nothing for one already let go. */
  private on(id: number, then: (one: Open) => void): void {
    const one = [...this.opened].find((each) => each.id === id)
    if (one !== undefined) then(one)
  }

  /** Records left: each port's giver hears what still waits. */
  sent(): void {
    for (const one of this.opened)
      if (one.id !== null) one.heard.left(this.dialled?.leftOn(one.id) ?? 0)
  }

  /** The connection ended, and every port with it; one asked for later is refused. */
  drop(): void {
    this.over = true
    this.dialled = null
    this.flush = () => undefined
    for (const one of this.opened) this.gone(one, PORT_LOST, 'the connection ended')
  }

  private begin(one: Open): void {
    if (this.dialled === null || one.id !== null) return
    try {
      one.id = this.dialled.openStream('tcp', utf8(JSON.stringify({ port: one.port })))
    } catch (error) {
      // The stream holds as many channels as it may, or the machine is leaving.
      queueMicrotask(() => this.gone(one, 429, String(error)))
      return
    }
    for (const bytes of one.early.splice(0)) this.dialled.sendBytes(one.id, bytes)
    if (one.ending) this.dialled.endStream(one.id)
    this.flush()
  }

  /** Both ways ended: the port is over. */
  private settle(one: Open): void {
    if (one.ending && one.heardDone) this.gone(one, 0, '')
  }

  private gone(one: Open, code: number, reason: string): void {
    if (this.opened.delete(one)) one.heard.closed(code, reason)
  }
}
