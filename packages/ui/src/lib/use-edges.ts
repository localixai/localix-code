/**
 * Whether a row that scrolls sideways has more past its start and its end, for its fades; a
 * vertical wheel scrolls it too (its scrollbar is hidden). Measured on scroll, on resize and when
 * what it holds changes.
 */
import { useEffect, useState } from 'react'

export interface Edges {
  readonly start: boolean
  readonly end: boolean
}

export function useEdges(row: React.RefObject<HTMLDivElement | null>): Edges {
  const [edges, setEdges] = useState<Edges>({ start: false, end: false })
  useEffect(() => {
    const node = row.current
    if (!node) return undefined
    const measure = () => {
      const start = node.scrollLeft > 1
      const end = node.scrollLeft + node.clientWidth < node.scrollWidth - 1
      setEdges((now) => (now.start === start && now.end === end ? now : { start, end }))
    }
    const wheel = (event: WheelEvent) => {
      if (node.scrollWidth <= node.clientWidth || Math.abs(event.deltaX) > Math.abs(event.deltaY))
        return
      event.preventDefault()
      node.scrollLeft += event.deltaY
    }
    measure()
    node.addEventListener('scroll', measure, { passive: true })
    node.addEventListener('wheel', wheel, { passive: false })
    const sizes = new ResizeObserver(measure)
    sizes.observe(node)
    const chips = new MutationObserver(measure)
    chips.observe(node, { childList: true, subtree: true })
    return () => {
      node.removeEventListener('scroll', measure)
      node.removeEventListener('wheel', wheel)
      sizes.disconnect()
      chips.disconnect()
    }
  }, [row])
  return edges
}
