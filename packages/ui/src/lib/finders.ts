/**
 * What finds where the keys are: each place with a find row (a terminal's, the chat's) says so
 * while it is drawn, by the element the keys are in when it is in use. The window's Find, Find Next
 * and Find Previous (the Edit menu's, ⌘F, ⌘G, ⇧⌘G) go to the one holding the keys; with none (a
 * file's editor, which has its own find), the key goes on to what has it.
 */
import type { RefObject } from 'react'
import { useEffect, useRef } from 'react'

export interface Finder {
  /** Opens the row with its query selected to type over (again: the query selected). */
  readonly open: () => void
  /** The next match, or the one before going `back`; nothing while the row is shut. */
  readonly step: (back: boolean) => void
}

const finders = new Map<HTMLElement, { readonly current: Finder }>()

/** The place that finds where the keys are, or none. */
export function finderInUse(): Finder | null {
  const focused = globalThis.document?.activeElement ?? null
  if (focused === null) return null
  for (const [node, finder] of finders) if (node.contains(focused)) return finder.current
  return null
}

/** `finder` finds while the keys are inside `node`, for as long as the caller is drawn. */
export function useFinder(node: RefObject<HTMLElement | null>, finder: Finder): void {
  const latest = useRef(finder)
  latest.current = finder
  useEffect(() => {
    const element = node.current
    if (element === null) return undefined
    finders.set(element, latest)
    return () => void finders.delete(element)
  }, [node])
}
