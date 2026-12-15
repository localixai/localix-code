/**
 * Whether an element is narrower than a width in root ems, as a container query on it reads
 * (`@container (max-width: …)`): for the few things a script must know beside what the sheet
 * already lays out (who holds a head while a narrow page stands over its list). Measured as its
 * size changes, never on a period.
 */
import type { RefObject } from 'react'
import { useLayoutEffect, useState } from 'react'

export function useNarrower(ref: RefObject<HTMLElement | null>, rem: number): boolean {
  const [narrow, setNarrow] = useState(false)
  useLayoutEffect(() => {
    const node = ref.current
    if (node === null) return undefined
    const root = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    // An element laid out nowhere (hidden, or a page with no layout) has no width to be narrow by.
    const read = () => setNarrow(node.clientWidth > 0 && node.clientWidth <= rem * root)
    read()
    if (typeof ResizeObserver === 'undefined') return undefined
    const sizes = new ResizeObserver(read)
    sizes.observe(node)
    return () => sizes.disconnect()
  }, [ref, rem])
  return narrow
}
