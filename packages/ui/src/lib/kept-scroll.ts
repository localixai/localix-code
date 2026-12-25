/**
 * Where a document that scrolls on its own was read, by its key: a tab turned back to, or a phone
 * folded or unfolded, draws the document anew, and it stands there again. Its place is taken as it
 * scrolls, never as it leaves: once out of the page an element has no scroll.
 */
import type { RefObject, UIEventHandler } from 'react'
import { useLayoutEffect, useRef } from 'react'

import { LruMap } from './lru.ts'

const places = new LruMap<string, number>(30)

/** The props of the element that scrolls the document of `key`; put in its place as it is drawn,
 *  and as what it holds comes (`ready`), where that is read first. */
export function useKeptScroll(
  key: string,
  ready = true,
): {
  readonly ref: RefObject<HTMLDivElement | null>
  readonly onScroll: UIEventHandler<HTMLDivElement>
} {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const top = places.get(key)
    if (ref.current && top !== undefined) ref.current.scrollTop = top
  }, [key, ready])
  return { ref, onScroll: (event) => places.set(key, event.currentTarget.scrollTop) }
}
