/**
 * Plan usage, a page of Settings: every agent whose plan localixd reads as a group of rows
 * (`plan-rows.tsx`), one drawing for every width; then, each in one soft line, those that have
 * said no window yet (an agent tells its usage with its replies, so a fresh localixd has none
 * until the next one) and those that report none. Never blank: with no window to draw, those
 * lines are the page's one quiet line where its rows would start, as an empty place.
 */
import type { AccountView, HarnessId, HarnessView, PlanUsage } from '@localix-code/contracts'

import { reports, silentText, unsaid, unsaidText } from '@localix-code/view'
import { useClock } from '../motion/use-clock.ts'
import { PlanGroup } from './plan-rows.tsx'

/** The account a harness uses now: the active one, else the first it said. */
export function accountOf(accounts: readonly AccountView[] | undefined): AccountView | null {
  return accounts?.find((account) => account.active) ?? accounts?.[0] ?? null
}

/** An account in a line: its plan and whose it is ("Claude Max · a@b.c"). */
export const accountSaid = (account: AccountView): string =>
  [account.label, account.email].filter(Boolean).join(' · ')

export function PlanUsageBlock(props: {
  readonly limits: readonly PlanUsage[]
  readonly harnesses: readonly HarnessView[]
  /** Each harness's accounts as it said them (`auth/status`); none known when absent. */
  readonly accounts?: Readonly<Record<HarnessId, readonly AccountView[]>>
}) {
  const now = useClock(false)
  const harnessOf = (usage: PlanUsage) =>
    props.harnesses.find((harness) => harness.id === usage.harness)
  const account = (usage: PlanUsage) => accountOf(props.accounts?.[usage.harness])
  const harnessName = (usage: PlanUsage) => harnessOf(usage)?.name ?? usage.harness
  /** In a note, the agent with its plan: "Codex (ChatGPT Plus)". */
  const name = (usage: PlanUsage) => {
    const plan = account(usage)?.label
    return plan ? `${harnessName(usage)} (${plan})` : harnessName(usage)
  }
  /** Under an agent's name: its plan and whose account it is. */
  const whose = (usage: PlanUsage) => {
    const said = account(usage)
    return said ? accountSaid(said) : null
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
    <>
      {shown.map((usage) => (
        <PlanGroup
          key={usage.harness}
          usage={usage}
          now={now}
          name={harnessName(usage)}
          icon={harnessOf(usage)?.icon ?? null}
          whose={whose(usage)}
        />
      ))}
      {waiting || silent ? (
        <div className="lx-quota-others">
          {waiting ? <p className="lx-quota-note">{waiting}</p> : null}
          {silent ? <p className="lx-quota-note">{silent}</p> : null}
        </div>
      ) : null}
    </>
  )
}
