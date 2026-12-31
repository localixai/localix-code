/**
 * All usage in one place by the send button: a 14px ring that fills with the context in use, in
 * the warning tone from 75 % and the error tone from 90 %, with no figure beside it (an empty ring
 * when the agent gives no context size, or nothing is used yet). Pointed at or focused, a card
 * shows this chat: `69% context used` over `176K / 256K tokens`, the last turn and this chat's
 * totals, and `Compact Now` when the agent offers that command. Pressed, it opens the usage
 * panel, every agent's plan windows; drawn alone (no panels), a press keeps the card open.
 * Under a finger a tap alone opens the card, as the ui's bottom sheet, Plan Usage a row in it: a
 * tap elsewhere leaves the browser's pointer where it was, and what comes to stand under it (the
 * ring, as the drawer slides away) is then hovered with nobody pointing at it.
 * Escape or a press outside closes the card.
 */
import type { UsageView } from '@localix-code/contracts'
import { motion, useReducedMotion } from 'motion/react'
import { memo, useCallback, useRef, useState } from 'react'

import { Drawer } from '../controls/drawer.tsx'
import { usePointerAt, usePointing } from '../controls/in-page.tsx'
import { Popover } from '../controls/popover.tsx'
import { useShowUsage } from '../home/history.tsx'
import { useCoarse } from '../lib/screen.ts'
import { contextShare } from '../lib/session-facts.ts'
import { ringLevel } from '@localix-code/view'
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

/** Opens on hover or keyboard focus where `pointed` says there is one, stays open after a click
 * until closed. */
function useCardOpen(pointed: boolean) {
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
    enter: () => setHover(pointed),
    leave: () => setHover(false),
  }
}

export interface UsageRingProps {
  readonly usage: UsageView | null
  /** Sends `/compact` when the agent offers that command; absent, the card offers nothing. */
  readonly compact?: (() => void) | null
}

export const UsageRing = memo(function UsageRing({ usage, compact = null }: UsageRingProps) {
  const finger = useCoarse()
  const pointing = usePointing()
  const card = useCardOpen(!finger && pointing)
  const at = usePointerAt(card.enter, card.leave)
  const showUsage = useShowUsage()
  const root = useRef<HTMLDivElement>(null)
  const share = contextShare(usage)
  const nothing = finger && share === null
  const label = share === null ? 'Usage' : `${Math.round(share)}% context used`
  const onCompact = compact
    ? () => {
        card.close()
        compact()
      }
    : null
  const onPlans = showUsage
    ? () => {
        card.close()
        showUsage()
      }
    : null
  // On a phone an empty ring by Send reads as a control that does nothing: it comes with its first
  // figure, and Plan Usage is in Settings meanwhile.
  if (nothing) return null
  return (
    <div
      ref={root}
      className="lx-usage"
      {...at}
      // Tab goes from the ring into its card, which stays for it.
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) card.leave()
      }}
    >
      <button
        type="button"
        className="lx-usage-button"
        aria-label={label}
        aria-expanded={card.open}
        aria-haspopup="dialog"
        data-level={share === null ? undefined : ringLevel(share)}
        onClick={() => {
          // Under a finger there is no hover: tapping opens this session's card with Plan Usage
          // one tap away inside it. With a mouse, hover shows the card and click opens Plan Usage.
          if (finger || !showUsage) return card.toggle()
          card.close()
          showUsage()
        }}
        onFocus={(event) => (event.target.matches(':focus-visible') ? card.enter() : undefined)}
      >
        <Ring share={share ?? 0} />
      </button>
      {finger ? (
        // Under a finger the card is the ui's one bottom sheet, its words the phone's roles.
        <Drawer open={card.open} close={card.close} title="Usage" fit className="lx-usage-sheet">
          <UsageCard usage={usage} share={share} compact={onCompact} openPlans={onPlans} />
        </Drawer>
      ) : (
        <Popover open={card.open} close={card.close} anchor={root} side="top" align="end">
          <UsageCard usage={usage} share={share} compact={onCompact} openPlans={onPlans} />
        </Popover>
      )}
    </div>
  )
})
