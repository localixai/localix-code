/**
 * The device's pages in memory, for tests of the window's page tabs: a page opened or sent
 * somewhere commits its load at once, each follower told, and what was opened is recorded.
 */
import type { PageState, WebPages } from '@localix-code/ui'

/** Pages that load an address at once, telling each follower its load. */
export function fakePages() {
  const states = new Map<string, PageState>()
  const followers = new Map<string, Set<(state: PageState) => void>>()
  const opened: string[] = []
  const went: string[] = []
  const tell = (id: string, state: PageState) => {
    states.set(id, state)
    for (const heard of followers.get(id) ?? []) heard(state)
  }
  // Each committed load is a new epoch, as the shell names them (`epoch.rs`).
  let loads = 0
  const load = (id: string, url: string) => {
    loads += 1
    const epoch = `e-${loads}`
    const base = { title: 'Shop', back: false, forward: false, failed: null }
    queueMicrotask(() => tell(id, { ...base, url, loading: true, epoch }))
    queueMicrotask(() => tell(id, { ...base, url, loading: false, epoch }))
  }
  const pages: WebPages = {
    open: (id, url) => {
      opened.push(`${id} ${url}`)
      states.set(id, {
        url,
        title: '',
        loading: true,
        back: false,
        forward: false,
        failed: null,
        epoch: null,
      })
      load(id, url)
    },
    close: () => undefined,
    place: () => undefined,
    go: (id, to) => {
      if (typeof to === 'object') {
        went.push(`${id} ${to.url}`)
        load(id, to.url)
      }
    },
    follow: (id, heard) => {
      const own = followers.get(id) ?? new Set()
      followers.set(id, own)
      own.add(heard)
      const now = states.get(id)
      if (now !== undefined) heard(now)
      return () => void own.delete(heard)
    },
    find: () => Promise.resolve({ at: 0, total: 0 }),
    size: () => undefined,
    pick: () => Promise.resolve(null),
    marks: () => undefined,
    unpick: () => undefined,
    live: () => [...states.keys()],
  }
  return { pages, opened, went, tell }
}
