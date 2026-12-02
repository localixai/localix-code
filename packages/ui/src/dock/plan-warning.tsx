/**
 * A quiet line over the composer when the session's harness is near a plan limit: a window at
 * 90 % or more (stale figures count too), as "5-hour limit at 92% · resets 14:00". Its × hides
 * it until the figure changes, so a window that keeps filling says so again.
 */
import type { PlanUsage } from '@localix-code/contracts'
import { useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { level, warningText, warningWindow } from '../lib/usage.ts'

export function PlanWarning({ limits }: { readonly limits: readonly PlanUsage[] }) {
  const [hidden, setHidden] = useState<string | null>(null)
  const plan = limits[0] ?? null
  const window = warningWindow(plan)
  if (!plan || !window) return null
  const figure = `${plan.harness}:${window.id}:${Math.round(window.percent)}`
  if (hidden === figure) return null
  return (
    <p className="lx-quota-warning" data-level={level(window.percent)} role="status">
      <Icon name="warn" size={12} />
      <span className="lx-quota-warning-text">{warningText(window)}</span>
      <IconButton icon="cross" label="Hide" size="sm" onClick={() => setHidden(figure)} />
    </p>
  )
}
