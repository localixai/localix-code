/**
 * A line over the composer when the session's harness is near a plan limit (a window at 80 % or
 * more, stale figures too): a clock, `Approaching weekly usage limit` (or `… reached` once full),
 * dim beside it `Resets Mon, Dec 7, 9:00 PM`, then Details, which opens the usage panel where it
 * is drawn, and × to hide it until the figure changes, so a window that keeps filling says so
 * again. Its clock takes the warning tone, the error tone from 95 %.
 */
import type { PlanUsage } from '@localix-code/contracts'
import { useState } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { useShowUsage } from '../home/history.tsx'
import { Icon } from '../icons/icon.tsx'
import { level, warningWindow, warningWords } from '@localix-code/view'

export function PlanWarning({ limits }: { readonly limits: readonly PlanUsage[] }) {
  const [hidden, setHidden] = useState<string | null>(null)
  const showUsage = useShowUsage()
  const plan = limits[0] ?? null
  const window = warningWindow(plan)
  if (!plan || !window) return null
  const figure = `${plan.harness}:${window.id}:${Math.round(window.percent)}`
  if (hidden === figure) return null
  const words = warningWords(window)
  return (
    <div className="lx-quota-warning" data-level={level(window.percent)} role="status">
      <Icon name="clock" size={14} />
      <span className="lx-quota-warning-text">{words.title}</span>
      {words.resets ? <span className="lx-quota-warning-resets">{words.resets}</span> : null}
      {showUsage ? (
        <Button look="quiet" onClick={showUsage}>
          Details
        </Button>
      ) : null}
      <IconButton icon="cross" label="Hide" size="sm" onClick={() => setHidden(figure)} />
    </div>
  )
}
