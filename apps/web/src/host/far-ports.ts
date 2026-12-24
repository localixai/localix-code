/**
 * The ports of a computer elsewhere, listened for on this device (TERM-165): each connection the
 * device's browser makes is carried to the computer as one byte stream of the connection the window
 * already has to it, sealed end to end (localixd `docs/channels.md`, "Ports"). A port is listened
 * for while some page is on it, and no longer. The computer decides whether this device may: its
 * refusal is kept, for the page to say why nothing came.
 */
import type { PortHeard, PortStream } from '@localix-code/transport-relay'
import { PORT_LOST, Ports } from '@localix-code/transport-relay'

/** What a connection made to this device tells. */
export interface ConnHeard {
  readonly bytes: (bytes: Uint8Array) => void
  readonly ended: () => void
  readonly gone: () => void
}

/** A connection made to this device, and what is done to it. */
export interface LoopbackConn {
  /** Resolves once the browser's side took them. */
  readonly write: (bytes: Uint8Array) => Promise<void>
  readonly end: () => void
  readonly drop: () => void
  /** So many of the bytes it gave went on: it may give as many more. */
  readonly took: (bytes: number) => void
}

/** This device's own loopback, where its shell can listen on it. */
export interface Loopback {
  /** Listens for `port` of the computer as `key`: `at` is the number here, the same one where it is free. */
  readonly listen: (
    key: string,
    port: number,
    opened: (conn: LoopbackConn) => ConnHeard,
  ) => Promise<{ readonly at: number; readonly stop: () => void }>
}

/** How long a page's connection waits for the window's own to the computer to come back. */
const BACK_WITHIN_MS = 10_000

/** Why the computer gave nothing, by the protocol's codes. */
const REFUSED: Readonly<Record<number, string>> = {
  403: 'does not let this device open its servers. Allow the terminal for this device there.',
  502: 'has no server on this port. Start it there, then try again.',
  [PORT_LOST]: 'could not be reached.',
}

/** Joins a connection made here to a stream there, each side's pace kept to the other's. */
function join(
  conn: LoopbackConn,
  open: (heard: PortHeard) => PortStream,
  /** Why the computer gave nothing, or null once it gave something. */
  told: (code: number | null) => void,
): ConnHeard {
  let unsent = 0
  let given = false
  const stream = open({
    bytes: (bytes, taken) => {
      if (!given) told(null)
      given = true
      conn.write(bytes).then(taken, () => {
        stream.close()
        conn.drop()
      })
    },
    done: () => conn.end(),
    closed: (code) => {
      if (code !== 0 && !given) told(code)
      conn.drop()
    },
    left: (left) => {
      if (left >= unsent) return
      conn.took(unsent - left)
      unsent = left
    },
  })
  return {
    bytes: (bytes) => {
      unsent += bytes.length
      stream.send(bytes)
    },
    ended: () => stream.end(),
    gone: () => stream.close(),
  }
}

export interface FarPorts {
  /** The ports of the window's next connection to the computer, given to it as it is made. */
  readonly connecting: () => Ports
  /** Listens for `port`; the number to open here. Held until `release` as many times. */
  readonly hold: (port: number) => Promise<number>
  readonly release: (port: number) => void
  /** Why the computer last gave nothing on `port`, in words after its name; null when it did. */
  readonly why: (port: number) => string | null
}

interface Held {
  count: number
  readonly at: Promise<{ readonly at: number; readonly stop: () => void }>
}

/** Whichever of the page's connections to the computer stands (a window kept warm behind the one in
 *  front has its own), or the next one within [`BACK_WITHIN_MS`]. */
class Carriers {
  private made: Ports[] = []
  private readonly waiting = new Set<(ports: Ports | null) => void>()

  /** The ports of a connection being made. */
  next(): Ports {
    const ports = new Ports()
    this.made.push(ports)
    for (const got of this.waiting) got(ports)
    return ports
  }

  /** Runs `then` with a connection's ports, now where there is one; null when none came. */
  carry(then: (ports: Ports | null) => void): void {
    this.made = this.made.filter((each) => !each.ended)
    const ready = this.made.find((each) => each.standing) ?? this.made.at(-1)
    if (ready !== undefined) return then(ready)
    const got = (ports: Ports | null): void => {
      clearTimeout(limit)
      this.waiting.delete(got)
      then(ports)
    }
    const limit = setTimeout(() => got(null), BACK_WITHIN_MS)
    this.waiting.add(got)
    return undefined
  }
}

/** A stream to `port` on `carriers`; what is done to it before a connection carries it is done then,
 *  in order. */
function openOn(carriers: Carriers, port: number, heard: PortHeard): PortStream {
  let stream: PortStream | null = null
  let early: ((stream: PortStream) => void)[] = []
  let over = false
  const act = (run: (stream: PortStream) => void): void => {
    if (stream) run(stream)
    else early.push(run)
  }
  carriers.carry((ports) => {
    if (over) return
    if (ports === null) return heard.closed(PORT_LOST, 'no connection')
    stream = ports.open(port, heard)
    for (const run of early) run(stream)
    early = []
  })
  return {
    send: (bytes) => act((on) => on.send(bytes)),
    end: () => act((on) => on.end()),
    close: () => {
      over = true
      act((on) => on.close())
    },
  }
}

/** The ports of the account's computer `device` as this device listens for them. */
export function farPorts(loopback: Loopback, device: string): FarPorts {
  const held = new Map<number, Held>()
  const refusals = new Map<number, number>()
  const carriers = new Carriers()
  return {
    connecting: () => carriers.next(),
    hold: async (port) => {
      const one = held.get(port) ?? {
        count: 0,
        at: loopback.listen(`${device}:${String(port)}`, port, (conn) =>
          join(
            conn,
            (heard) => openOn(carriers, port, heard),
            (code) => (code === null ? refusals.delete(port) : refusals.set(port, code)),
          ),
        ),
      }
      one.count += 1
      held.set(port, one)
      try {
        return (await one.at).at
      } catch (error) {
        held.delete(port)
        throw error
      }
    },
    release: (port) => {
      const one = held.get(port)
      if (one === undefined) return
      one.count -= 1
      if (one.count > 0) return
      held.delete(port)
      refusals.delete(port)
      void one.at.then(({ stop }) => stop()).catch(() => undefined)
    },
    why: (port) => {
      const code = refusals.get(port)
      return code === undefined ? null : (REFUSED[code] ?? 'gave no answer.')
    },
  }
}
