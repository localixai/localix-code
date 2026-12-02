/**
 * The harness's plan usage as a chip in the composer's row: its mark, a mini bar of the fullest
 * window, and `42% 5h · 17% wk`. Hover, focus or a click opens the windows as cards. Hidden when
 * the harness reports nothing, and when the row folds it away (`form` hidden).
 */
import type { PlanUsage } from '@localix-code/contracts'
import { useCallback, useRef, useState } from 'react'

import { HarnessIcon } from '../controls/harness-icon.tsx'
import { PlanBars } from '../controls/plan-bars.tsx'
import { Popover } from '../controls/popover.tsx'
import { chipText, level, REPORTS, STALE, worstWindow } from '../lib/usage.ts'
import { useClock } from '../motion/use-clock.ts'
import type { Form } from './toolbar-fit.ts'

export interface PlanChipProps {
  /** The plan usage of the session's harness: none or one. */
  readonly limits: readonly PlanUsage[]
  /** The harness's mark, as the daemon sends it. */
  readonly icon: string | null
  /** The harness's name, for its monogram when it has no mark. */
  readonly name: string
  readonly form?: Form
}

function MiniBar({ percent }: { readonly percent: number }) {
  const used = Math.round(Math.min(100, Math.max(0, percent)))
  return (
    <span className="lx-plan-chip-bar" data-level={level(percent)} aria-hidden="true">
      <span className="lx-quota-fill" style={{ width: `${used}%` }} />
    </span>
  )
}

function PlanCard({ plan }: { readonly plan: PlanUsage }) {
  const now = useClock(false)
  return (
    <div className="lx-usage-card lx-plan-chip-card" role="dialog" aria-label="Plan usage">
      <h3 className="lx-usage-title">Plan usage</h3>
      <PlanBars usage={plan} now={now} />
    </div>
  )
}

export function PlanChip({ limits, icon, name, form = 'full' }: PlanChipProps) {
  const [hover, setHover] = useState(false)
  const [pinned, setPinned] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const close = useCallback(() => {
    setHover(false)
    setPinned(false)
  }, [])
  const plan = limits[0] ?? null
  const worst = worstWindow(plan)
  if (!plan || !worst || !REPORTS[plan.state] || form === 'hidden') return null
  const text = chipText(plan)
  return (
    <div
      ref={root}
      className="lx-plan-chip"
      data-stale={STALE[plan.state] ? '' : undefined}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <button
        type="button"
        className="lx-foot-chip lx-plan-chip-button"
        aria-label={`Plan usage: ${text}`}
        aria-expanded={hover || pinned}
        aria-haspopup="dialog"
        onClick={() => setPinned((value) => !value)}
      >
        <HarnessIcon svg={icon} name={name} size={12} />
        <MiniBar percent={worst.percent} />
        <span className="lx-plan-chip-text">{text}</span>
      </button>
      <Popover open={hover || pinned} close={close} anchor={root} side="top" align="end">
        <PlanCard plan={plan} />
      </Popover>
    </div>
  )
}
