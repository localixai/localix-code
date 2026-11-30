/**
 * One strip in the composer's top: a line that names what is going on (its mark, a summary, what
 * it counts on the right, a chevron) and, pressed, unfolds a list under it with its own scroll.
 * `leading` is a control before the line that is not the fold, such as the way back up from a
 * subagent. Every strip of the composer is drawn by this one, so they read as one stack.
 */
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'
import { useId } from 'react'

import { Icon } from '../icons/icon.tsx'
import { MOTION } from '../motion/transitions.ts'

export interface StripProps {
  /** What the strip is, for a screen reader. */
  readonly label: string
  readonly mark: ReactNode
  readonly summary: ReactNode
  /** On the right of the line: a count, a time, status dots. */
  readonly meta?: ReactNode
  readonly leading?: ReactNode
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
  /** The unfolded list's rows; none makes the line plain, with no fold. */
  readonly children?: ReactNode
}

export function Strip(props: StripProps) {
  const { label, mark, summary, meta, leading, open, setOpen, children } = props
  const list = useId()
  const still = useReducedMotion() ?? false
  const folds = children !== undefined && children !== null
  return (
    <section className="lx-strip" aria-label={label} data-open={(open && folds) || undefined}>
      <div className="lx-strip-line">
        {leading}
        <button
          type="button"
          className="lx-strip-head"
          aria-expanded={folds ? open : undefined}
          aria-controls={folds ? list : undefined}
          disabled={!folds}
          onClick={() => setOpen(!open)}
        >
          <span className="lx-strip-mark" aria-hidden="true">
            {mark}
          </span>
          <span className="lx-strip-summary">{summary}</span>
          {meta ? <span className="lx-strip-meta">{meta}</span> : null}
          {folds ? <Icon name="chevron-down" size={12} className="lx-strip-chevron" /> : null}
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && folds ? (
          <motion.div
            id={list}
            className="lx-strip-fold"
            initial={still ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={still ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
            exit={still ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={MOTION.item}
          >
            <ul className="lx-strip-rows">{children}</ul>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  )
}
