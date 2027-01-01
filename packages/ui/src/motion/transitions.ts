/**
 * The lab's motion, as `motion` transitions: the same durations and eases as Localix Remote, so a
 * card arrives, a chevron turns and a button settles the same way in every product. The CSS side
 * of the same values is in the kit's `styles/tokens.css` (`@localix-code/ui-kit`) (`--lx-duration-*`, `--lx-ease-*`).
 */
import type { Transition } from 'motion/react'

const EASE = {
  standard: [0.2, 0.9, 0.32, 1],
  soft: [0.22, 1, 0.36, 1],
  exit: [0.4, 0, 1, 1],
} as const

export const MOTION = {
  section: { duration: 0.3, ease: EASE.standard },
  item: { duration: 0.22, ease: EASE.standard },
  /** An overlay arriving from its anchor (popover, dialog, menu): crisp, zero bounce. */
  in: { duration: 0.16, ease: EASE.soft },
  /** An overlay leaving: faster than arrival, fade-only, never lingering after dismissal. */
  out: { duration: 0.12, ease: EASE.exit },
  /** A pure opacity cross-fade, used under reduced motion and for in-place transitions. */
  fade: { duration: 0.15, ease: EASE.standard },
  /** A small thing snapping to a state (toggle, badge, press release): bounce-0 critical damping. */
  pop: { type: 'spring', stiffness: 520, damping: 44 },
  /** A larger thing coming to rest (panel, chosen mark, toast): bounce-0 critical damping. */
  settle: { type: 'spring', stiffness: 420, damping: 39 },
  /** A body that grows out of the edge of the screen: it has weight, and comes to rest past its end by a little, once. */
  unfold: { type: 'spring', stiffness: 190, damping: 21.5 },
  /** What pours out of it, from a card to a chat: the same weight over a longer way, and hardly past its end. */
  pour: { type: 'spring', stiffness: 175, damping: 23.5 },
  /** What is taken back into it: it hastens, and is gone into the rest. */
  drawn: { duration: 0.24, ease: [0.45, 0, 0.7, 0.4] },
  /** What travels along it, larger and further: it only arrives. */
  glide: { type: 'spring', stiffness: 230, damping: 27 },
  /** A thing flung by a finger running on to its rest: bounce-0, slower than a settle. */
  coast: { type: 'spring', stiffness: 180, damping: 27 },
  roll: { type: 'spring', stiffness: 280, damping: 26, mass: 0.8 },
} as const satisfies Record<string, Transition>
