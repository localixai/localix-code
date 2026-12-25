/**
 * Which page holds which port of a computer elsewhere, and what a number of this device stands for
 * in that page's addresses (TERM-165, `far-pages.ts`). The device may listen for the computer's
 * port on another number, and only on `127.0.0.1` whatever loopback host was written; a page's
 * history names such a number after its port was let go, so every one a page was opened on is
 * remembered until the page closes.
 */
import { onThisDevice } from '@localix-code/ui'

import type { FarPorts } from './far-ports.ts'

/** The port an address of the loopback names; null for any other address. */
function portOf(url: string): number | null {
  if (!onThisDevice(url)) return null
  const { port, protocol } = new URL(url)
  return port === '' ? (protocol === 'https:' ? 443 : 80) : Number(port)
}

/** The one address this device listens on for a computer's port. */
const LISTENED = '127.0.0.1'

/** The loopback's other addresses, which nothing here listens on: `[::1]`, `127.0.0.2`. */
const UNLISTENED = /^(\[::1\]|127\.(?!0\.0\.1$).+)$/

/** What a number of this device stands for in a page's addresses. */
interface Place {
  /** The computer's port. */
  readonly port: number
  /** The host as it was written, where this device listens on another. */
  readonly host: string | null
}

/** `url` of the computer as this device opens it, its port listened for at `at`. */
function here(url: string, at: number): string {
  const next = new URL(url)
  next.port = String(at)
  if (UNLISTENED.test(next.hostname)) next.hostname = LISTENED
  return next.href
}

/** `url` of this device as the computer's own address, by what its number stands for. */
function there(url: string, { port, host }: Place): string {
  const next = new URL(url)
  next.port = String(port)
  if (host !== null && next.hostname === LISTENED) next.hostname = host
  return next.href
}

/** One page's way to the computer. */
interface Way {
  /** The computer's port the page holds, and the number it is opened on here. */
  held: { readonly port: number; readonly at: number } | null
  /** The newest thing asked of the page: a port that comes late for an older one is let go. */
  turn: number
  /** Every number the page was opened on here. */
  readonly places: Map<number, Place>
}

export class FarWays {
  private readonly ways = new Map<string, Way>()

  constructor(private readonly ports: FarPorts) {}

  /** Runs `go` with the address to open for `url`, its port held for page `id`. */
  through(id: string, url: string, go: (url: string) => void): void {
    const way = this.ways.get(id) ?? { held: null, turn: 0, places: new Map() }
    this.ways.set(id, way)
    way.turn += 1
    const { turn } = way
    const port = portOf(url)
    if (port === null) {
      this.release(way)
      return go(url)
    }
    const { hostname } = new URL(url)
    const host = UNLISTENED.test(hostname) ? hostname : null
    const opened = (at: number): void => {
      way.held = { port, at }
      way.places.set(at, { port, host })
      go(here(url, at))
    }
    if (way.held?.port === port) return opened(way.held.at)
    const current = () => this.ways.get(id) === way && way.turn === turn
    this.ports.hold(port).then(
      (at) => {
        if (!current()) return this.ports.release(port)
        this.release(way)
        opened(at)
      },
      // This device cannot listen: the page says itself that no server answered here.
      () => {
        if (current()) go(url)
      },
    )
  }

  /** What page `id` waits for a port to do is not done any more. */
  drop(id: string): void {
    const way = this.ways.get(id)
    if (way !== undefined) way.turn += 1
  }

  /** The page closed: its port is let go. */
  closed(id: string): void {
    const way = this.ways.get(id)
    this.ways.delete(id)
    if (way !== undefined) this.release(way)
  }

  /** `url`, as page `id` says it here, as the computer's own address; `port` while the page holds
   *  that port at that number. Null for an address the page was never opened on through here. */
  told(id: string, url: string): { readonly url: string; readonly port: number | null } | null {
    const way = this.ways.get(id)
    const at = portOf(url)
    const place = at === null ? undefined : way?.places.get(at)
    if (place === undefined) return null
    return { url: there(url, place), port: way?.held?.at === at ? place.port : null }
  }

  /** What `url` names on the computer: a page there that is open on another number here asks for a
   *  new window at that number, which is the computer's port all the same. */
  meant(url: string): string {
    const at = portOf(url)
    if (at === null) return url
    const way = [...this.ways.values()].find(({ held }) => held?.at === at && held.port !== at)
    const place = way?.places.get(at)
    return place === undefined ? url : there(url, place)
  }

  private release(way: Way): void {
    if (way.held !== null) this.ports.release(way.held.port)
    way.held = null
  }
}
