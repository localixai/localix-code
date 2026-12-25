/**
 * The composer's round button: an arrow while there is something to send (queued behind a running
 * turn), a solid stop square while a turn runs with nothing typed. Sending launches the arrow up and out; the stop square turns in
 * on a spring. Quiet until there is something to do; the same button, never a second one, so the
 * hand finds it in one place.
 *
 * Ported from a MIT-licensed component collection (see `packages/ui/NOTICE.md`).
 */
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { memo } from 'react'

import { Icon } from '../icons/icon.tsx'
import { MOTION } from '../motion/transitions.ts'

export interface SendButtonProps {
  readonly stop: boolean
  readonly ready: boolean
  /** A turn runs and there is text: the press queues it behind the turn. */
  readonly queues: boolean
  /** Bumped on each send, so the arrow plays its launch. */
  readonly sent: number
  readonly press: () => void
  /** What the arrow does, where it is not Send. */
  readonly says?: string
  /** What the square stops, where it is not the chat's turn. */
  readonly stops?: string
}

export const SendButton = memo(function SendButton({
  stop,
  queues,
  ready,
  sent,
  press,
  says = 'Send',
  stops = 'Stop (Escape)',
}: SendButtonProps) {
  const still = useReducedMotion() ?? false
  const live = stop || ready
  const label = stop ? stops : queues ? 'Queue: sends when the turn ends' : says
  return (
    <motion.button
      type="button"
      className="lx-send"
      data-live={live ? '' : undefined}
      aria-label={label}
      title={label}
      aria-disabled={!live}
      onClick={() => (live ? press() : undefined)}
      whileTap={{ scale: live && !still ? 0.9 : 1 }}
    >
      <span className="lx-send-face">
        <AnimatePresence mode="popLayout" initial={false}>
          {stop ? (
            <motion.span
              key="stop"
              className="lx-send-stop"
              initial={still ? { opacity: 0 } : { scale: 0, rotate: -45 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              exit={still ? { opacity: 0 } : { scale: 0 }}
              transition={MOTION.pop}
            >
              <Icon name="stop" size={14} />
            </motion.span>
          ) : (
            <motion.span
              key={`arrow-${sent}`}
              className="lx-send-arrow"
              initial={still ? { opacity: 0 } : { y: 12, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={
                still
                  ? { opacity: 0 }
                  : { y: -18, opacity: 0, transition: { duration: 0.2, ease: 'easeIn' } }
              }
              transition={MOTION.pop}
            >
              <Icon name="arrow-up" size={15} />
            </motion.span>
          )}
        </AnimatePresence>
      </span>
    </motion.button>
  )
})
