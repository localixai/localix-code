/** How far the shelf is open, or what stands beside it, as a spring has it: the real one (`shelf.tsx`) and the one in a picture (`shelf-picture.tsx`). */
import type { MotionValue } from 'motion/react'
import { animate, useMotionValue, useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'

import { MOTION } from '../motion/transitions.ts'

/** In so much time a card or a chat is back in it, for the most part. */
const TAKEN_S = 0.13

/** How far it is open, as a spring has it. */
export function useGrown(isOpen: boolean, holds = false): MotionValue<number> {
  const still = useReducedMotion() ?? false
  const open = useMotionValue(isOpen ? 1 : 0)
  // What stands beside it is taken in first.
  const held = useRef(holds)
  if (isOpen) held.current = holds
  useEffect(() => {
    const to = isOpen ? 1 : 0
    if (still) return open.jump(to)
    const delay = !isOpen && held.current ? TAKEN_S : 0
    const going = animate(open, to, { ...MOTION.unfold, delay })
    return () => going.stop()
  }, [open, isOpen, still])
  return open
}
