/**
 * The page in front as the chat is told of it (TERM-136): a `page` ref naming the live page (its
 * id in the window), its address, title and the load it shows, so the composer offers it as the
 * message's context the way it offers the file in front (`useImplicit`). Sent, it is the page's
 * small handle, never its text (`resolve-page.ts`). Told again only when what the ref holds
 * changes: a new address, title or load, not every loading step.
 */
import type { ContextRef, PageRef } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import { useWebPages } from './web-context.ts'
import type { PageState } from './web-pages.ts'

/** Page `id` as a ref: named by its title, by its address while it has none. */
export function pageSight(id: string, state: PageState): PageRef {
  const title = state.title.trim()
  return {
    kind: 'page',
    target: { kind: 'internal', id },
    url: state.url,
    label: title === '' ? state.url : title,
    epoch: state.epoch,
  }
}

/** The page `id` in front as a ref, as its state goes; null with no page in front. */
export function usePageSight(id: string | null): ContextRef | null {
  const pages = useWebPages()
  const [heard, setHeard] = useState<{ readonly id: string; readonly state: PageState } | null>(
    null,
  )
  useEffect(() => {
    if (pages === null || id === null) return undefined
    return pages.follow(id, (state) => setHeard({ id, state }))
  }, [pages, id])
  return id !== null && heard?.id === id ? pageSight(id, heard.state) : null
}
