/**
 * What the usage ring opens, in a compact scale: a 12px headline `69% context used` over an 11px
 * dim `176K / 256K tokens`, then Last turn (its tokens by the kinds the agent gave, and the
 * total), This chat (the cost when the agent counts it, and the tokens of the turns seen in this
 * window), Plan (the harness's windows as cards), and `Compact now` when the agent offers it.
 * Each part shows only when it has something to say.
 */
import type { PlanUsage, TokenUsage, UsageView } from '@localix-code/contracts'
import type { ReactNode } from 'react'

import { Button } from '../controls/button.tsx'
import { PlanBars } from '../controls/plan-bars.tsx'
import { formatCost, formatTokens, reports, tokenRows } from '../lib/usage.ts'
import { useClock } from '../motion/use-clock.ts'

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="lx-usage-section" aria-label={title}>
      <h3 className="lx-usage-title">{title}</h3>
      {children}
    </section>
  )
}

function Row({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <p className="lx-usage-line lx-usage-kv">
      <span>{label}</span>
      <span>{value}</span>
    </p>
  )
}

function Context({ usage, share }: { readonly usage: UsageView; readonly share: number }) {
  return (
    <header className="lx-usage-top">
      <p className="lx-usage-headline">{Math.round(share)}% context used</p>
      <p className="lx-usage-detail">
        {formatTokens(usage.contextUsed ?? 0)} / {formatTokens(usage.contextSize ?? 0)} tokens
      </p>
    </header>
  )
}

function LastTurn({ tokens }: { readonly tokens: TokenUsage }) {
  return (
    <Section title="Last turn">
      {tokenRows(tokens).map((row) => (
        <Row key={row.label} label={row.label} value={formatTokens(row.value)} />
      ))}
      <Row label="Total" value={formatTokens(tokens.total)} />
    </Section>
  )
}

function ThisChat({ usage }: { readonly usage: UsageView }) {
  const seen = usage.seen
  return (
    <Section title="This chat">
      {usage.cost ? <Row label="Cost" value={formatCost(usage.cost)} /> : null}
      {seen ? (
        <p className="lx-usage-line">
          {formatTokens(seen.tokens.total)} tokens over {seen.turns}{' '}
          {seen.turns === 1 ? 'turn' : 'turns'} seen here
        </p>
      ) : null}
    </Section>
  )
}

/** Compact now, when the agent offers it; Refresh, beside a plan. */
function Actions(props: {
  readonly compact: (() => void) | null
  readonly refresh: (() => void) | null
}) {
  const { compact, refresh } = props
  if (!compact && !refresh) return null
  return (
    <div className="lx-usage-actions">
      {compact ? (
        <Button look="quiet" onClick={compact}>
          Compact now
        </Button>
      ) : null}
      {refresh ? (
        <Button look="quiet" onClick={refresh}>
          Refresh
        </Button>
      ) : null}
    </div>
  )
}

export interface UsageCardProps {
  readonly usage: UsageView | null
  readonly plan: PlanUsage | null
  readonly share: number | null
  readonly compact: (() => void) | null
  /** Reads the plan's windows again now; offered beside the plan. */
  readonly refresh: (() => void) | null
}

export function UsageCard({ usage, plan, share, compact, refresh }: UsageCardProps) {
  const now = useClock(false)
  return (
    <div className="lx-usage-card" role="dialog" aria-label="Usage">
      {usage && share !== null ? <Context usage={usage} share={share} /> : null}
      {usage?.lastTurn ? <LastTurn tokens={usage.lastTurn} /> : null}
      {usage && (usage.cost || usage.seen) ? <ThisChat usage={usage} /> : null}
      {plan && reports(plan) ? (
        <Section title="Plan">
          <PlanBars usage={plan} now={now} />
        </Section>
      ) : null}
      <Actions compact={compact} refresh={plan ? refresh : null} />
    </div>
  )
}
