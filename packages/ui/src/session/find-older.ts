/**
 * Find in a chat whose older history is with the computer still: with no match in what the page
 * holds, the older pages are read one after another until one has it, no more than a few for a
 * query. "No results" is said only of the whole chat.
 */
import type { SessionView } from '@localix-code/contracts'
import { useEffect, useRef, useSyncExternalStore } from 'react'

import type { PageStore } from '../page/store.ts'

/** The most older pages one query reads (each up to 512 KB): what a phone still scrolls well. */
const PAGES = 12

/** What is said with no match, by what stands of the chat's older history. */
const NONE: { readonly [H in SessionView['history']]: string | undefined } = {
  loading: 'Looking',
  more: 'Not in newer messages',
  complete: undefined,
  cut: undefined,
}

/** The words for no match in `session`, older pages read meanwhile while `query` has none. */
export function useFindOlder(
  store: PageStore,
  session: string | undefined,
  { query, none }: { readonly query: string; readonly none: boolean },
): string | undefined {
  const { view } = useSyncExternalStore(store.subscribe, store.snapshot)
  const chat = Object.values(view.open).find((each) => each.id === session)
  const history = chat?.history
  const id = chat?.id
  const pages = useRef({ query, read: 0 })
  if (pages.current.query !== query) pages.current = { query, read: 0 }
  const wants = query !== '' && none && history === 'more'
  useEffect(() => {
    if (!wants || id === undefined || pages.current.read >= PAGES) return
    pages.current.read += 1
    store.host.post({ type: 'history.older', session: id })
  }, [wants, id, store, query])
  return history === undefined ? undefined : NONE[history]
}
