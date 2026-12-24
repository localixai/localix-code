/**
 * The device's pages as a computer elsewhere has them (TERM-165): an address of the loopback
 * (`localhost:3000`) means the computer the window is on, since that is where its agents and its
 * terminals start servers, so the page is opened through that computer's port (`far-ports.ts`).
 * The address stays the one the person pressed: where this device listens on another number, the
 * page is told apart from it here and nowhere else. Every other address goes as it is.
 */
import type { PageState, WebPages } from '@localix-code/ui'
import { onThisDevice } from '@localix-code/ui'

import type { FarPorts } from './far-ports.ts'

/** The port an address of the loopback names; null for any other address. */
function portOf(url: string): number | null {
  if (!onThisDevice(url)) return null
  const { port, protocol } = new URL(url)
  return port === '' ? (protocol === 'https:' ? 443 : 80) : Number(port)
}

/** `url` on port `to` of the same host. */
function moved(url: string, to: number): string {
  const next = new URL(url)
  next.port = String(to)
  return next.href
}

interface Carried {
  /** The computer's port the page holds. */
  readonly port: number
  /** The number it is opened on here. */
  at: number
}

export function farPages(pages: WebPages, ports: FarPorts, computer: string): WebPages {
  const carried = new Map<string, Carried>()
  /** The newest thing asked of each page: a port that comes late for an older one is let go. */
  const asked = new Map<string, number>()
  let count = 0

  const leave = (id: string): void => {
    const now = carried.get(id)
    if (now === undefined) return
    carried.delete(id)
    ports.release(now.port)
  }
  /** Runs `go` with the address to open for `url`, its port held for page `id`. */
  const through = (id: string, url: string, go: (url: string) => void): void => {
    count += 1
    const turn = count
    asked.set(id, turn)
    const port = portOf(url)
    if (port === null) {
      leave(id)
      return go(url)
    }
    const now = carried.get(id)
    if (now?.port === port) return go(moved(url, now.at))
    ports.hold(port).then(
      (at) => {
        if (asked.get(id) !== turn) return ports.release(port)
        leave(id)
        carried.set(id, { port, at })
        go(at === port ? url : moved(url, at))
      },
      // This device cannot listen: the page says itself that no server answered here.
      () => {
        if (asked.get(id) === turn) go(url)
      },
    )
  }
  const seen = (id: string, state: PageState): PageState => {
    const now = carried.get(id)
    if (now === undefined || portOf(state.url) !== now.at) return state
    const why = state.failed === null ? null : ports.why(now.port)
    return {
      ...state,
      url: now.at === now.port ? state.url : moved(state.url, now.port),
      on: computer,
      ...(why === null ? {} : { failed: `${computer} ${why}` }),
    }
  }
  return {
    ...pages,
    open: (id, url) => through(id, url, (at) => pages.open(id, at)),
    close: (id) => {
      asked.delete(id)
      pages.close(id)
      leave(id)
    },
    go: (id, where) =>
      typeof where === 'string'
        ? pages.go(id, where)
        : through(id, where.url, (url) => pages.go(id, { url })),
    follow: (id, heard) => pages.follow(id, (state) => heard(seen(id, state))),
  }
}
