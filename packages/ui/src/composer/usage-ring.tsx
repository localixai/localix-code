/**
 * The session's usage by the send button: a 14px ring that fills with the context in use (or,
 * when the agent gives no context figure, with the fullest plan window, drawn with a dashed
 * track so it reads as the plan), in the warning tone from 75 % and the error tone from 90 %.
 * A card opens on hover or focus: `69% context used` over `176K / 256K tokens`, then the last
 * turn, this chat and the harness's plan windows, and `Compact now` when the agent offers that
 * command. A press opens the usage panel, every harness's plan usage over the screen; drawn alone
 * (no panels), a press keeps the card open instead. Escape or a press outside closes the card.
 */
import type { PlanUsage, UsageView } from '@localix-code/contracts'
import { motion, useReducedMotion } from 'motion/react'
import { useCallback, useRef, useState } from 'react'

import { Popover } from '../controls/popover.tsx'
import { useShowUsage } from '../home/history.tsx'
import { useHost } from '../host.tsx'
import { contextShare } from '../lib/session-facts.ts'
import { ringLevel, worstWindow } from '../lib/usage.ts'
import { MOTION } from '../motion/transitions.ts'
import { UsageCard } from './usage-card.tsx'

const SIZE = 14
const RADIUS = 6
const LENGTH = 2 * Math.PI * RADIUS

function Ring({ share, plan }: { readonly share: number; readonly plan: boolean }) {
  const still = useReducedMotion() ?? false
  const middle = SIZE / 2
  return (
    <svg
      className="lx-ring"
      data-plan={plan ? '' : undefined}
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

/** What the ring shows: the context's share, else the fullest plan window, and its name. */
function ringFace(usage: UsageView | null, plan: PlanUsage | null) {
  const share = contextShare(usage)
  const worst = worstWindow(plan)
  const shown = share ?? worst?.percent ?? null
  const label =
    share !== null
      ? `${Math.round(share)}% context used`
      : worst
        ? `${worst.label} limit ${Math.round(worst.percent)}% used`
        : 'Usage'
  return { share, worst, shown, label }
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
  /** The plan usage of the session's harness: none or one. */
  readonly limits: readonly PlanUsage[]
  /** Sends `/compact` when the agent offers that command; absent, the card offers nothing. */
  readonly compact?: (() => void) | null
}

export function UsageRing({ usage, limits, compact = null }: UsageRingProps) {
  const card = useCardOpen()
  const host = useHost()
  const showUsage = useShowUsage()
  const root = useRef<HTMLDivElement>(null)
  const plan = limits[0] ?? null
  const { share, worst, shown, label } = ringFace(usage, plan)
  if (shown === null && !usage?.cost && !usage?.lastTurn && !plan) return null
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
        data-level={shown === null ? undefined : ringLevel(shown)}
        onClick={() => {
          if (!showUsage) return card.toggle()
          card.close()
          showUsage()
        }}
        onFocus={(event) => (event.target.matches(':focus-visible') ? card.enter() : undefined)}
        onBlur={card.leave}
      >
        <Ring share={shown ?? 0} plan={share === null && worst !== null} />
        {shown !== null ? <span className="lx-usage-pct">{Math.round(shown)}%</span> : null}
      </button>
      <Popover open={card.open} close={card.close} anchor={root} side="top" align="end">
        <UsageCard
          usage={usage}
          plan={plan}
          share={share}
          compact={onCompact}
          refresh={() => host.post({ type: 'usage.refresh' })}
        />
      </Popover>
    </div>
  )
}
