/**
 * The device's pages as a computer elsewhere has them (TERM-165): an address of the loopback
 * (`localhost:3000`) means the computer the window is on, since that is where its agents and its
 * terminals start servers, so the page is opened through that computer's port (`far-ports.ts`).
 * The address stays the one the person pressed: where this device listens on another number, or
 * not at all on the host written (`[::1]`), the page is told apart from it here and nowhere else
 * (`far-ways.ts`). Every other address goes as it is.
 *
 * A port is held until its page is closed or another address is asked for in it. The page's own
 * history still names a port let go so: where Back comes to one and nothing answers, the port is
 * taken again and the address loaded once more; where the port has another number by then, that load
 * is a new step of the history, so the old one is passed by when Back comes to it again. One of these serves every window onto the computer
 * (`farPagesOf`), so the one that closes a page lets go of what another opened.
 */
import type { PageState, WebPages } from '@localix-code/ui'

import type { FarPorts } from './far-ports.ts'
import { FarWays } from './far-ways.ts'

/** Taking a port again for an address of a page's history: under way, the failure not said yet; or
 *  spent, so that a second failure is said. */
type Again = 'taking' | 'spent'

/** `computer` is the computer's name as it is now. */
export function farPages(pages: WebPages, ports: FarPorts, computer: () => string): WebPages {
  const ways = new FarWays(ports)
  const again = new Map<string, Again>()
  /** Each page's addresses here that were loaded on another number since. */
  const moved = new Map<string, Set<string>>()

  /** What the person asks of the page: it comes before a port being taken again. */
  const ask = (id: string, url: string, go: (url: string) => void): void => {
    again.set(id, 'spent')
    ways.through(id, ways.meant(url), (at) => {
      again.delete(id)
      go(at)
    })
  }
  /** The port of `url`, which the page has as `was`, let go as it went on, taken again, and `url`
   *  loaded once. */
  const retake = (id: string, url: string, was: string): void => {
    again.set(id, 'taking')
    ways.through(id, url, (at) => {
      again.set(id, 'spent')
      if (at !== was) moved.set(id, (moved.get(id) ?? new Set()).add(was))
      pages.go(id, { url: at })
    })
  }
  const seen = (id: string, state: PageState): PageState => {
    if (state.failed === null && !state.loading && again.get(id) === 'spent') again.delete(id)
    const told = ways.told(id, state.url)
    if (told === null) return state
    const { url, port } = told
    if (port !== null) {
      const why = state.failed === null ? null : ports.why(port)
      const failed = why === null ? state.failed : `${computer()} ${why}`
      return { ...state, url, on: computer(), failed }
    }
    const passed = moved.get(id)?.has(state.url) === true
    if (state.failed !== null && !again.has(id) && !passed) retake(id, url, state.url)
    return again.get(id) === 'taking'
      ? { ...state, url, on: computer(), failed: null, loading: true }
      : { ...state, url }
  }
  return {
    ...pages,
    open: (id, url) => ask(id, url, (at) => pages.open(id, at)),
    close: (id) => {
      again.delete(id)
      moved.delete(id)
      pages.close(id)
      ways.closed(id)
    },
    go: (id, where) => {
      if (typeof where !== 'string') return ask(id, where.url, (url) => pages.go(id, { url }))
      if (again.get(id) === 'taking') ways.drop(id)
      again.delete(id)
      if (where === 'reload') moved.delete(id)
      return pages.go(id, where)
    },
    follow: (id, heard) => pages.follow(id, (state) => heard(seen(id, state))),
    pick: async (id) => {
      const picked = await pages.pick(id)
      return picked && { ...picked, url: ways.told(id, picked.url)?.url ?? picked.url }
    },
  }
}
