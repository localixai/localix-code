/**
 * The frame every question to the person is drawn in, docked over the composer: a small label
 * naming what kind of question it is, the title, what it is about, and its answers in the footer.
 * It rises in on the lab's ease. It takes the focus when it appears, unless the person is typing
 * somewhere, and the keys it answers (an option's number) work while the focus is inside it.
 */
import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'

import { MOTION } from '../motion/transitions.ts'

const TYPING = 'textarea, input, select, [contenteditable="true"]'

export interface AskFrameProps {
  readonly label: string
  readonly title: string
  readonly children?: ReactNode
  readonly footer: ReactNode
  /** A key pressed inside the card, not in a field; returns whether it was used. */
  readonly onKey?: (key: string) => boolean
}

export function AskFrame({ label, title, children, footer, onKey }: AskFrameProps) {
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    const active = document.activeElement
    if (active instanceof HTMLElement && active.closest(TYPING)) return
    root.current?.focus({ preventScroll: true })
  }, [])
  return (
    <motion.section
      ref={root}
      className="lx-ask"
      tabIndex={-1}
      aria-label={`${label}: ${title}`}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 4, transition: { duration: 0.12 } }}
      transition={MOTION.section}
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return
        if (event.target instanceof HTMLElement && event.target.closest(TYPING)) return
        if (onKey?.(event.key)) event.preventDefault()
      }}
    >
      <div className="lx-ask-label">{label}</div>
      <div className="lx-ask-title">{title}</div>
      {children ? <div className="lx-ask-body">{children}</div> : null}
      <div className="lx-ask-footer">{footer}</div>
    </motion.section>
  )
}
