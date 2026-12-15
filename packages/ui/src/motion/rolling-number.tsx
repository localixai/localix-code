/**
 * A number whose digits roll like an odometer when it changes: each digit is a column of 0 to 9
 * that springs to its new place, so 19 → 20 turns both columns. Used for the context share, which
 * changes now and then; a count that ticks every second is plain text. Screen readers read the plain value; reduced motion jumps.
 *
 * Ported from a MIT-licensed component collection (see `packages/ui/NOTICE.md`).
 */
import { motion, useReducedMotion } from 'motion/react'

import { MOTION } from './transitions.ts'

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const

function Digit({ digit, still }: { readonly digit: number; readonly still: boolean }) {
  return (
    <span className="lx-roll-digit" aria-hidden="true">
      {/* A digit in the flow, unseen: it gives the cell the line's baseline and a digit's width,
          so the rolling column over it stands on the words' baseline beside it. */}
      <span className="lx-roll-ghost">0</span>
      <motion.span
        className="lx-roll-column"
        initial={false}
        animate={{ y: `${-digit * 10}%` }}
        transition={still ? { duration: 0 } : MOTION.roll}
      >
        {DIGITS.map((value) => (
          <span key={value}>{value}</span>
        ))}
      </motion.span>
    </span>
  )
}

export interface RollingNumberProps {
  readonly value: number
  /** Text after the digits, not rolled: `%`, `s`. */
  readonly suffix?: string
  readonly className?: string
}

export function RollingNumber({ value, suffix = '', className }: RollingNumberProps) {
  const still = useReducedMotion() ?? false
  const digits = String(Math.max(0, Math.round(value)))
    .split('')
    .map(Number)
  return (
    <span className={className ? `lx-roll ${className}` : 'lx-roll'}>
      <span className="lx-sr">{`${Math.round(value)}${suffix}`}</span>
      {digits.map((digit, index) => (
        // Keyed from the right, so a column keeps its identity as the number grows.
        <Digit key={digits.length - index} digit={digit} still={still} />
      ))}
      {suffix ? <span aria-hidden="true">{suffix}</span> : null}
    </span>
  )
}
