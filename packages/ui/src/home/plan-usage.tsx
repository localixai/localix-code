/**
 * Plan usage at the top of the history: every harness whose plan localixd reads, its windows as
 * cards (one line of label and share per harness when the panel is narrow), and those that report
 * none folded into one dim line at the end. Nothing at all when no harness reports.
 */
import type { HarnessView, PlanUsage } from '@localix-code/contracts'

import { PlanBars } from '../controls/plan-bars.tsx'
import { reports, silentText } from '../lib/usage.ts'
import { useClock } from '../motion/use-clock.ts'

export function PlanUsageBlock(props: {
  readonly limits: readonly PlanUsage[]
  readonly harnesses: readonly HarnessView[]
}) {
  const now = useClock(false)
  const name = (usage: PlanUsage) =>
    props.harnesses.find((harness) => harness.id === usage.harness)?.name ?? usage.harness
  const shown = props.limits.filter(reports)
  if (shown.length === 0) return null
  const silent = silentText(props.limits.filter((usage) => !reports(usage)).map(name))
  return (
    <section className="lx-quota-usage" aria-label="Plan usage">
      <h2 className="lx-quota-usage-title">Plan usage</h2>
      {shown.map((usage) => (
        <div key={usage.harness} className="lx-quota-usage-item">
          <div className="lx-quota-wide">
            <PlanBars usage={usage} now={now} name={name(usage)} />
          </div>
          <div className="lx-quota-narrow">
            <PlanBars usage={usage} now={now} name={name(usage)} compact />
          </div>
        </div>
      ))}
      {silent ? <p className="lx-quota-note">{silent}</p> : null}
    </section>
  )
}
