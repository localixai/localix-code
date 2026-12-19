/**
 * What the usage ring opens, in a few quiet lines: `69% context used` over a dim `176K / 256K
 * tokens`; Last turn with its total and, dim under it, its tokens by the kinds the agent gave;
 * This chat with its cost (or its tokens) and, dim under it, the turns seen in this window; and
 * `Compact Now` when the agent offers it. Each line shows only when it has something to say, and
 * nothing frames or rules them apart; with nothing used yet, one dim line says so. The plan's
 * windows are the usage panel's, which a press on the ring opens.
 */
import type { UsageView } from '@localix-code/contracts'

import { formatCost, formatTokens, turnMetrics } from '@localix-code/view'
import { Icon } from '../icons/icon.tsx'
import { RollingNumber } from '../motion/rolling-number.tsx'

function Line(props: {
  readonly label: string
  readonly value: string
  readonly detail: string | null
}) {
  return (
    <div className="lx-usage-row" aria-label={props.label}>
      <p className="lx-usage-line lx-usage-kv">
        <span>{props.label}</span>
        <span>{props.value}</span>
      </p>
      {props.detail ? <p className="lx-usage-detail">{props.detail}</p> : null}
    </div>
  )
}

function Context({ usage, share }: { readonly usage: UsageView; readonly share: number }) {
  return (
    <header className="lx-usage-top">
      <p className="lx-usage-headline">
        <RollingNumber value={share} suffix="%" /> context used
      </p>
      <p className="lx-usage-detail">
        {formatTokens(usage.contextUsed ?? 0)} / {formatTokens(usage.contextSize ?? 0)} tokens
      </p>
    </header>
  )
}

function ThisChat({ usage }: { readonly usage: UsageView }) {
  const seen = usage.seen
  const tokens = seen ? `${formatTokens(seen.tokens.total)} tokens` : ''
  const turns = seen ? `over ${seen.turns} ${seen.turns === 1 ? 'turn' : 'turns'} seen here` : ''
  return usage.cost ? (
    <Line
      label="This chat"
      value={formatCost(usage.cost)}
      detail={seen ? `${tokens} ${turns}` : null}
    />
  ) : (
    <Line label="This chat" value={tokens} detail={turns} />
  )
}

/** Whether the chat has anything of its usage to say yet. */
const said = (usage: UsageView | null, share: number | null): boolean =>
  share !== null || Boolean(usage?.lastTurn || usage?.cost || usage?.seen)

export interface UsageCardProps {
  readonly usage: UsageView | null
  readonly share: number | null
  readonly compact: (() => void) | null
  /** Opens Plan Usage for all agents; shown as a clear row under this session's context. */
  readonly openPlans?: (() => void) | null
}

export function UsageCard({ usage, share, compact, openPlans = null }: UsageCardProps) {
  return (
    <div className="lx-usage-card" role="dialog" aria-label="Usage">
      {said(usage, share) ? null : <p className="lx-usage-detail">Nothing used in this chat yet</p>}
      {usage && share !== null ? <Context usage={usage} share={share} /> : null}
      {usage?.lastTurn ? (
        <Line
          label="Last turn"
          value={formatTokens(usage.lastTurn.total)}
          detail={turnMetrics(usage.lastTurn)}
        />
      ) : null}
      {usage && (usage.cost || usage.seen) ? <ThisChat usage={usage} /> : null}
      {compact ? (
        <button type="button" className="lx-link-button lx-usage-compact" onClick={compact}>
          Compact Now
        </button>
      ) : null}
      {openPlans ? (
        <button type="button" className="lx-usage-plans" onClick={openPlans}>
          <span>Plan Usage</span>
          <Icon name="chevron-right" size={14} />
        </button>
      ) : null}
    </div>
  )
}
