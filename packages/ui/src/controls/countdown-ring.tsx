/**
 * The ring at a button's end that drains while the button waits to press itself (a flow's
 * Continue): its stroke runs out over `seconds` by the sheet's keyframes (`seal.css`), the seconds
 * left rolling inside it on the ui's clock (one timer for the next whole second, LS-EVT-1), and
 * the ring's running out is the event that calls `done`. Under Reduce Motion it stands full, says
 * no number, and the button waits for its press.
 */
import { useReducedMotion } from 'motion/react'
import { useState, type CSSProperties } from 'react'

import { RollingWords } from '../motion/rolling-words.tsx'
import { useClock } from '../motion/use-clock.ts'

export interface Countdown {
  readonly seconds: number
  readonly done: () => void
}

export function CountdownRing({ seconds, done }: Countdown) {
  const still = useReducedMotion() === true
  const [from] = useState(() => Date.now())
  const now = useClock(!still)
  const left = Math.max(0, seconds - Math.floor((now - from) / 1000))
  const style = { '--lx-countdown': String(seconds) } as CSSProperties
  return (
    <span className="lx-countdown" style={style} aria-hidden="true">
      <svg viewBox="0 0 32 32" focusable="false">
        <circle className="lx-countdown-track" cx={16} cy={16} r={13} />
        <circle
          className="lx-countdown-ring"
          cx={16}
          cy={16}
          r={13}
          pathLength={1}
          onAnimationEnd={done}
        />
      </svg>
      <span className="lx-countdown-left">
        <RollingWords>{String(left)}</RollingWords>
      </span>
    </span>
  )
}
