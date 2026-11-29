/**
 * The composer's row of chips over the field: one line that scrolls sideways when the chips
 * outgrow it, never a pile that pushes the field down. A vertical wheel scrolls it too, and an
 * edge with more chips past it fades out (the scrollbar is hidden).
 */
import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

interface Edges {
  readonly start: boolean
  readonly end: boolean
}

function useEdges(row: React.RefObject<HTMLDivElement | null>): Edges {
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

export function ChipRow({ children }: { readonly children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null)
  const edges = useEdges(row)
  return (
    <div
      ref={row}
      className="lx-chip-row"
      data-fade-start={edges.start ? '' : undefined}
      data-fade-end={edges.end ? '' : undefined}
    >
      {children}
    </div>
  )
}
