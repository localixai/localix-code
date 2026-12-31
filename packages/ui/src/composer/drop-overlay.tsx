/**
 * What the screen shows while a drag it can use is over it, ported from motion-brew-components'
 * file drop (MIT, see NOTICE): a dashed outline whose dashes march while the drag is over, a tile
 * in the middle whose cloud lifts its arrow, and words that blur in. On the drop a ripple spreads
 * from where it fell and the tile gulps it down, and the layer is gone with it, in half a second:
 * the field under it has the caret by then. Reduced motion keeps the
 * states and drops the movement. It never takes the pointer: the zone under it gets the drop.
 */
import { AnimatePresence, motion, useAnimationControls, useReducedMotion } from 'motion/react'
import { useEffect } from 'react'

/** The lab's soft ease, as motion-brew's file drop glides. */
const GLIDE = [0.22, 1, 0.36, 1] as const
const POP = { type: 'spring', stiffness: 520, damping: 30 } as const
/** How long what was let go takes to land, in seconds. */
const LANDS = 0.36

export interface Landing {
  /** Where the drop fell, in the layer's own pixels. */
  readonly x: number
  readonly y: number
  readonly id: number
}

/** The cloud with its arrow, the arrow lifting while `up`. */
function Cloud({ up, still }: { readonly up: boolean; readonly still: boolean }) {
  return (
    <svg
      className="lx-drop-cloud"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4.2 15.1A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.2" />
      <motion.g
        animate={{ y: up && !still ? -2 : 0 }}
        transition={{ duration: 0.3, ease: [0.68, -0.6, 0.32, 1.6] }}
      >
        <path d="M12 13v8" />
        <path d="m8 17 4-4 4 4" />
      </motion.g>
    </svg>
  )
}

/** The outline: its dashes march while the drag is over. */
function Outline({ over, still }: { readonly over: boolean; readonly still: boolean }) {
  return (
    <svg className="lx-drop-outline" aria-hidden="true">
      <motion.rect
        x="0.75"
        y="0.75"
        width="calc(100% - 1.5px)"
        height="calc(100% - 1.5px)"
        rx="9"
        fill="none"
        strokeWidth="1.5"
        strokeDasharray="6 6"
        animate={{ strokeDashoffset: over && !still ? [0, -24] : 0 }}
        transition={
          over && !still ? { duration: 0.6, ease: 'linear', repeat: Infinity } : { duration: 0.2 }
        }
      />
    </svg>
  )
}

export function DropOverlay(props: {
  readonly over: boolean
  readonly landing: Landing | null
  readonly landed: () => void
}) {
  const { over, landing, landed } = props
  const still = useReducedMotion() ?? false
  const tile = useAnimationControls()
  useEffect(() => {
    if (!landing) return
    if (still) return landed()
    void tile.start({
      y: [0, 7, -3, 0],
      scale: [1, 0.86, 1.06, 1],
      transition: { duration: LANDS, ease: GLIDE },
    })
  }, [landing, still, tile])
  return (
    <AnimatePresence>
      {over || landing ? (
        <motion.div
          key="drop"
          className="lx-drop-overlay"
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.16 } }}
          transition={{ duration: 0.18 }}
        >
          <Outline over={over} still={still} />
          {landing && !still ? (
            <motion.span
              key={landing.id}
              className="lx-drop-ripple"
              style={{ left: landing.x - 280, top: landing.y - 280 }}
              initial={{ scale: 0, opacity: 1 }}
              animate={{ scale: 1, opacity: 0 }}
              transition={{ duration: LANDS, ease: [0.16, 1, 0.3, 1] }}
              onAnimationComplete={landed}
            />
          ) : null}
          <div className="lx-drop-center">
            <motion.span animate={tile} className="lx-drop-tile-wrap">
              <motion.span
                className="lx-drop-tile"
                data-over={over || undefined}
                animate={{ y: over && !still ? -4 : 0, scale: over && !still ? 1.08 : 1 }}
                transition={POP}
              >
                <Cloud up={over} still={still} />
              </motion.span>
            </motion.span>
            <motion.span
              className="lx-drop-words"
              initial={still ? { opacity: 0 } : { opacity: 0, y: 6, filter: 'blur(3px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{ duration: 0.25, ease: GLIDE }}
            >
              {landing && !over ? 'Added to the message' : 'Drop to add to the message'}
            </motion.span>
            <span className="lx-drop-sub">Files, folders and images</span>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
