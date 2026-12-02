/**
 * A line that opens a body under it: a thought, a tool chain, a step, a compaction summary. The
 * line is one button with `aria-expanded`; its chevron turns as the body opens by its height.
 * `attention` opens it when it becomes true (a call failed) unless the person already chose, and
 * `lazy` mounts the body only once opened.
 */
import type { ReactNode } from 'react'
import { useEffect, useId, useRef, useState } from 'react'

import { Icon } from '../icons/icon.tsx'
import { Collapse } from '../motion/collapse.tsx'

export interface FoldProps {
  readonly summary: ReactNode
  readonly children: ReactNode
  readonly className?: string
  readonly initialOpen?: boolean
  readonly attention?: boolean
  readonly lazy?: boolean
  /** No body to open: the line is drawn the same, without the button. */
  readonly still?: boolean
  readonly onToggle?: (open: boolean) => void
}

/** Opens on a rising `attention`, never against a choice the person made. */
function useFoldOpen(initial: boolean, attention: boolean) {
  const [open, setOpen] = useState(initial || attention)
  const chosen = useRef(false)
  const previous = useRef(attention)
  useEffect(() => {
    if (attention && !previous.current && !chosen.current) setOpen(true)
    previous.current = attention
  }, [attention])
  const toggle = () => {
    chosen.current = true
    setOpen((value) => !value)
  }
  return { open, toggle }
}

export function Fold(props: FoldProps) {
  const { summary, children, className, initialOpen = false, attention = false } = props
  const { lazy = true, still = false, onToggle } = props
  const { open, toggle } = useFoldOpen(initialOpen, attention)
  const id = useId()
  const classes = className ? `lx-fold ${className}` : 'lx-fold'
  if (still) {
    return (
      <div className={classes}>
        <div className="lx-fold-line">{summary}</div>
      </div>
    )
  }
  return (
    <div className={classes} data-open={open ? '' : undefined}>
      <button
        type="button"
        className="lx-fold-line"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          onToggle?.(!open)
          toggle()
        }}
      >
        {summary}
        <Icon name="chevron-right" size={12} className="lx-fold-chevron" />
      </button>
      <Collapse id={id} open={open} lazy={lazy}>
        {children}
      </Collapse>
    </div>
  )
}
