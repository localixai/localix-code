/**
 * The lab's motion, as `motion` transitions: the same durations and eases as Localix Remote, so a
 * card arrives, a chevron turns and a button settles the same way in every product. The CSS side
 * of the same values is in the kit's `styles/tokens.css` (`@localix-code/ui-kit`) (`--lx-duration-*`, `--lx-ease-*`).
 */
import type { Transition } from 'motion/react'

const EASE = {
  standard: [0.2, 0.9, 0.32, 1],
  emphasized: [0.16, 1, 0.3, 1],
  soft: [0.22, 1, 0.36, 1],
} as const

export const MOTION = {
  page: { duration: 0.42, ease: EASE.emphasized },
  section: { duration: 0.3, ease: EASE.standard },
  item: { duration: 0.22, ease: EASE.standard },
  micro: { duration: 0.16, ease: EASE.standard },
  soft: { duration: 0.45, ease: EASE.soft },
  /** A small thing snapping to a state: a toggle, a badge, a press released. */
  pop: { type: 'spring', stiffness: 520, damping: 30 },
  /** A larger thing coming to rest: a panel, a digit that rolled. */
  settle: { type: 'spring', stiffness: 420, damping: 34 },
  roll: { type: 'spring', stiffness: 280, damping: 26, mass: 0.8 },
} as const satisfies Record<string, Transition>
