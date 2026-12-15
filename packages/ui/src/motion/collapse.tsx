/**
 * A body that opens and closes by its height: the grid-rows technique, so it animates to the
 * content's real height with no measuring, and the content settles into place a moment after the
 * room opens (no blur: only its place and opacity move). Closed content is inert and hidden from
 * screen readers; `lazy` mounts it only once first opened, so a long transcript of closed tool
 * bodies costs nothing.
 */
import type { ReactNode } from 'react'
import { useRef } from 'react'

export interface CollapseProps {
  readonly open: boolean
  readonly id?: string
  readonly lazy?: boolean
  readonly className?: string
  readonly children: ReactNode
}

export function Collapse({ open, id, lazy = false, className, children }: CollapseProps) {
  const opened = useRef(open)
  if (open) opened.current = true
  return (
    <div
      id={id}
      className={className ? `lx-collapse ${className}` : 'lx-collapse'}
      data-open={open ? '' : undefined}
      aria-hidden={!open}
      inert={!open}
    >
      <div className="lx-collapse-inner">{!lazy || opened.current ? children : null}</div>
    </div>
  )
}
