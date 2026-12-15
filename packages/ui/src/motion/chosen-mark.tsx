/**
 * The mark under what is chosen in a row of choices (a segment, a settings place, an agent's tab,
 * the step under way), gliding from the one chosen before on the settling spring, so the eye
 * follows the choice. A row names its own (`group`, from `useId`), so two rows never trade marks;
 * the mark is drawn by the row's class (its veil, its radius), laid under the choice's words.
 * Under Reduce Motion, or `still` (a choice made by the keys, which lands at once), it stands
 * where it goes.
 */
import { motion, useReducedMotion } from 'motion/react'

import { MOTION } from './transitions.ts'

export function ChosenMark(props: {
  readonly group: string
  readonly className: string
  readonly still?: boolean
}) {
  const reduced = useReducedMotion() === true
  return (
    <motion.span
      layoutId={props.group}
      className={props.className}
      aria-hidden="true"
      transition={reduced || props.still === true ? { duration: 0 } : MOTION.settle}
    />
  )
}
