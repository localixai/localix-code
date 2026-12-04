/**
 * Plan usage, the usage panel's body: every harness whose plan localixd reads, its windows as
 * cards (one line of label and share per harness when the panel is narrow); then, each in one dim
 * line, those that have said no window yet (a harness tells its usage with its replies, so a
 * fresh localixd has none until the next one) and those that report none. Never blank: with no
 * window to draw, those lines are the panel's one quiet line in its middle, as an empty place.
 */
import type { AccountView, HarnessId, HarnessView, PlanUsage } from '@localix-code/contracts'

import { PlanBars } from '../controls/plan-bars.tsx'
import { reports, silentText, unsaid, unsaidText } from '@localix-code/view'
import { useClock } from '../motion/use-clock.ts'

/** The account a harness uses now: the active one, else the first it said. */
function accountOf(accounts: readonly AccountView[] | undefined): AccountView | null {
  return accounts?.find((account) => account.active) ?? accounts?.[0] ?? null
}

export function PlanUsageBlock(props: {
  readonly limits: readonly PlanUsage[]
  readonly harnesses: readonly HarnessView[]
  /** Each harness's accounts as it said them (`auth/status`); none known when absent. */
  readonly accounts?: Readonly<Record<HarnessId, readonly AccountView[]>>
}) {
  const now = useClock(false)
  const account = (usage: PlanUsage) => accountOf(props.accounts?.[usage.harness])
  const harnessName = (usage: PlanUsage) =>
    props.harnesses.find((harness) => harness.id === usage.harness)?.name ?? usage.harness
  /** In a note, the agent with its plan: "Codex (ChatGPT Plus)". */
  const name = (usage: PlanUsage) => {
    const plan = account(usage)?.label
    return plan ? `${harnessName(usage)} (${plan})` : harnessName(usage)
  }
  /** Under an agent's windows: its plan and whose account it is. */
  const whose = (usage: PlanUsage) => {
    const said = account(usage)
    return said ? [said.label, said.email].filter(Boolean).join(' · ') : null
  }
  const shown = props.limits.filter(reports)
  const waiting = unsaidText(props.limits.filter(unsaid).map(name))
  const silent = silentText(
    props.limits.filter((usage) => !reports(usage) && !unsaid(usage)).map(name),
  )
  if (shown.length === 0) {
    return (
      <p className="lx-quiet lx-panel-empty">
        {[waiting, silent].filter(Boolean).join(' ') || 'No agent reports plan usage.'}
      </p>
    )
  }
  return (
    <section className="lx-quota-usage" aria-label="Plan usage">
      {shown.map((usage) => (
        <div key={usage.harness} className="lx-quota-usage-item">
          <div className="lx-quota-wide">
            <PlanBars usage={usage} now={now} name={harnessName(usage)} whose={whose(usage)} />
          </div>
          <div className="lx-quota-narrow">
            <PlanBars usage={usage} now={now} name={harnessName(usage)} compact />
          </div>
        </div>
      ))}
      {waiting ? <p className="lx-quota-note">{waiting}</p> : null}
      {silent ? <p className="lx-quota-note">{silent}</p> : null}
    </section>
  )
}
