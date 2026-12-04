/**
 * This chat's usage by the send button: a 14px ring that fills with the context in use, in the
 * warning tone from 75 % and the error tone from 90 %; with no context figure from the agent, an
 * empty ring and no share. It is the chat's own: the plan's windows are the plan chip's, never
 * the ring's. A card opens on hover or focus: `69% context used` over `176K / 256K tokens`, then
 * the last turn and this chat, and `Compact now` when the agent offers that command. With nothing
 * of the chat's to say, there is no ring. A press opens the usage panel, every harness's plan usage over the screen; drawn alone
 * (no panels), a press keeps the card open instead. Escape or a press outside closes the card.
 */
import type { UsageView } from '@localix-code/contracts'
import { motion, useReducedMotion } from 'motion/react'
import { useCallback, useRef, useState } from 'react'

import { Popover } from '../controls/popover.tsx'
import { useShowUsage } from '../home/history.tsx'
import { contextShare } from '../lib/session-facts.ts'
import { ringLevel } from '../lib/usage.ts'
import { MOTION } from '../motion/transitions.ts'
import { UsageCard } from './usage-card.tsx'

const SIZE = 14
const RADIUS = 6
const LENGTH = 2 * Math.PI * RADIUS

function Ring({ share }: { readonly share: number }) {
  const still = useReducedMotion() ?? false
  const middle = SIZE / 2
  return (
    <svg
      className="lx-ring"
      width={SIZE}
      height={SIZE}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      aria-hidden="true"
    >
      <circle className="lx-ring-track" cx={middle} cy={middle} r={RADIUS} />
      <motion.circle
        className="lx-ring-fill"
        cx={middle}
        cy={middle}
        r={RADIUS}
        strokeDasharray={LENGTH}
        initial={false}
        animate={{ strokeDashoffset: LENGTH * (1 - Math.min(100, share) / 100) }}
        transition={still ? { duration: 0 } : MOTION.settle}
      />
    </svg>
  )
}

/** Opens on hover or keyboard focus, stays open after a click until closed. */
function useCardOpen() {
  const [hover, setHover] = useState(false)
  const [pinned, setPinned] = useState(false)
  const close = useCallback(() => {
    setHover(false)
    setPinned(false)
  }, [])
  return {
    open: hover || pinned,
    close,
    toggle: () => setPinned((value) => !value),
    enter: () => setHover(true),
    leave: () => setHover(false),
  }
}

export interface UsageRingProps {
  readonly usage: UsageView | null
  /** Sends `/compact` when the agent offers that command; absent, the card offers nothing. */
  readonly compact?: (() => void) | null
}

export function UsageRing({ usage, compact = null }: UsageRingProps) {
  const card = useCardOpen()
  const showUsage = useShowUsage()
  const root = useRef<HTMLDivElement>(null)
  const share = contextShare(usage)
  if (share === null && !usage?.cost && !usage?.lastTurn && !usage?.seen) return null
  const label = share === null ? "This chat's usage" : `${Math.round(share)}% context used`
  const onCompact = compact
    ? () => {
        card.close()
        compact()
      }
    : null
  return (
    <div ref={root} className="lx-usage" onMouseEnter={card.enter} onMouseLeave={card.leave}>
      <button
        type="button"
        className="lx-usage-button"
        aria-label={label}
        aria-expanded={card.open}
        aria-haspopup="dialog"
        data-level={share === null ? undefined : ringLevel(share)}
        onClick={() => {
          if (!showUsage) return card.toggle()
          card.close()
          showUsage()
        }}
        onFocus={(event) => (event.target.matches(':focus-visible') ? card.enter() : undefined)}
        onBlur={card.leave}
      >
        <Ring share={share ?? 0} />
        {share !== null ? <span className="lx-usage-pct">{Math.round(share)}%</span> : null}
      </button>
      <Popover open={card.open} close={card.close} anchor={root} side="top" align="end">
        <UsageCard usage={usage} share={share} compact={onCompact} />
      </Popover>
    </div>
  )
}
