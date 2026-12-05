/**
 * The composer's row of chips over the field: one line that scrolls sideways when the chips
 * outgrow it, never a pile that pushes the field down. A vertical wheel scrolls it too, and an
 * edge with more chips past it fades out (the scrollbar is hidden).
 */
import type { ReactNode } from 'react'
import { useRef } from 'react'

import { useEdges } from '../lib/use-edges.ts'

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
