/**
 * Words rising out of a blur one after another and settling sharp: how a chain's summary takes
 * the place of the call that was at work, or a title arrives. A screen reader hears the sentence
 * once; reduced motion shows it at once. `animate` false draws plain text (a row that mounted
 * already settled never plays).
 *
 * Ported from a MIT-licensed component collection (see `packages/ui/NOTICE.md`).
 */
import { motion, useReducedMotion } from 'motion/react'
import { Fragment } from 'react'

export interface BlurWordsProps {
  readonly text: string
  readonly animate?: boolean
}

/** Seconds between words. */
const STAGGER = 0.05
const EASE = [0.22, 1, 0.36, 1] as const

export function BlurWords({ text, animate = true }: BlurWordsProps) {
  const still = useReducedMotion() ?? false
  if (!animate || still) return <span>{text}</span>
  const words = text.split(' ')
  return (
    <span aria-label={text}>
      {words.map((word, index) => (
        // The words of one fixed text: the position is the word's identity.
        // oxlint-disable-next-line react/no-array-index-key
        <Fragment key={index}>
          <motion.span
            aria-hidden="true"
            className="lx-blur-word"
            initial={{ opacity: 0, y: '0.3em', filter: 'blur(4px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            transition={{ duration: 0.45, ease: EASE, delay: Math.min(index, 8) * STAGGER }}
          >
            {word}
          </motion.span>
          {index < words.length - 1 ? ' ' : null}
        </Fragment>
      ))}
    </span>
  )
}
