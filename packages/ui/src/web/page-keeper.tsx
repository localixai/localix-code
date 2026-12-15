/**
 * The window's pages kept in step with its documents (TERM-136): a page lives while some work
 * session has its tab, and goes with the last one (its native view and what it holds); each page's
 * title names its tab once it comes; the address it moves to is kept in its document, so after a
 * restart it opens where it was. One keeper per window, drawn by `WindowScope` beside the stores.
 */
import { useEffect, useSyncExternalStore } from 'react'

import type { DocsStore } from '../workspace/docs-store.ts'
import { pageMoved, pageOf } from '../workspace/docs.ts'
import { useWebPages } from './web-context.ts'

/** The titles of the window's pages by id, a new map each change; empty where none has one. */
let titles: ReadonlyMap<string, string> = new Map()
const heard = new Set<() => void>()

function titled(id: string, title: string | null): void {
  if ((titles.get(id) ?? null) === title) return
  const next = new Map(titles)
  if (title === null || title === '') next.delete(id)
  else next.set(id, title)
  titles = next
  for (const listener of heard) listener()
}

const subscribe = (listener: () => void) => {
  heard.add(listener)
  return () => void heard.delete(listener)
}

/** The pages' titles by id as the keeper last heard them, for what reads them outside a render
 *  (the window's list of pages). */
export const pageTitles = (): ReadonlyMap<string, string> => titles

/** The pages' titles by id, for their tabs (`labelOf` falls back to the host while there is none). */
export const usePageTitles = (): ReadonlyMap<string, string> =>
  useSyncExternalStore(subscribe, () => titles)

/** The address of every page some session has open, by id. */
function livePages(docs: DocsStore): ReadonlyMap<string, string> {
  const live = new Map<string, string>()
  for (const work of docs.every())
    for (const doc of work.docs) {
      const page = pageOf(doc)
      if (page !== null) live.set(page.id, page.url)
    }
  return live
}

export function PageKeeper({ docs }: { readonly docs: DocsStore }) {
  const pages = useWebPages()
  useEffect(() => {
    if (pages === null) return undefined
    const followed = new Map<string, () => void>()
    const keep = () => {
      const live = livePages(docs)
      for (const [id, stop] of followed) {
        if (live.has(id)) continue
        stop()
        followed.delete(id)
        pages.close(id)
        titled(id, null)
      }
      for (const id of live.keys()) {
        if (followed.has(id)) continue
        const stop = pages.follow(id, (state) => {
          titled(id, state.title)
          if (state.failed === null) docs.changeEvery((now) => pageMoved(now, id, state.url))
        })
        followed.set(id, stop)
      }
    }
    keep()
    const stop = docs.subscribe(keep)
    return () => {
      stop()
      for (const each of followed.values()) each()
    }
  }, [pages, docs])
  return null
}
