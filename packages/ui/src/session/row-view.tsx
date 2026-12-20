/**
 * One row of the conversation, drawn by its kind through registries typed over the unions
 * (LS-TYPE-3): a lone item by its item kind, a chain by its activity line. Rows are memoised by
 * their item, so a streaming reply re-renders only itself.
 */
import type { FC } from 'react'
import { memo } from 'react'

import type { LoneItem, Row } from '../lib/rows.ts'
import { sameRow } from '../lib/rows.ts'
import { PartBoundary } from '../controls/part-boundary.tsx'
import { ActivityLine } from './activity/activity-line.tsx'
import { AgentText } from './items/agent-text.tsx'
import { Compaction } from './items/compaction.tsx'
import { Notice } from './items/notice.tsx'
import { Thought } from './items/thought.tsx'
import { UserMessage } from './items/user-message.tsx'
import { SubagentCard } from './subagents/subagent-card.tsx'
import { useSubagents } from './subagents/subagents-context.tsx'

type LoneViews = {
  readonly [K in LoneItem['kind']]: FC<{ readonly item: Extract<LoneItem, { kind: K }> }>
}

const LONE: LoneViews = {
  user: UserMessage,
  text: AgentText,
  thought: Thought,
  notice: Notice,
  compaction: Compaction,
}

type RowViews = { readonly [K in Row['kind']]: FC<{ readonly row: Extract<Row, { kind: K }> }> }

const ROWS: RowViews = {
  item: ({ row }) => {
    const View = LONE[row.item.kind] as FC<{ readonly item: LoneItem }>
    return <View item={row.item} />
  },
  chain: ({ row }) => <ActivityLine id={row.id} steps={row.steps} />,
  subagent: SessionCard,
}

/** The card of a subagent that runs as its own session; nothing once it is no longer listed. */
function SessionCard({ row }: { readonly row: Extract<Row, { kind: 'subagent' }> }) {
  const subagent = useSubagents().byId.get(row.subagent)
  return subagent ? <SubagentCard subagent={subagent} /> : null
}

export const RowView = memo(function RowView({
  row,
  fresh,
  last = false,
}: {
  readonly row: Row
  readonly fresh: boolean
  /** The agent's last settled words (`lastAnswer`): their actions stay in sight. */
  readonly last?: boolean
}) {
  const View = ROWS[row.kind] as FC<{ readonly row: Row }>
  return (
    <div
      className="lx-row"
      data-row-id={row.id}
      data-fresh={fresh ? '' : undefined}
      data-last={last ? '' : undefined}
    >
      <PartBoundary resetKey={row.id} label="This message could not be drawn.">
        <View row={row} />
      </PartBoundary>
    </div>
  )
}, sameProps)

type Props = { row: Row; fresh: boolean; last?: boolean }

function sameProps(a: Props, b: Props): boolean {
  return a.fresh === b.fresh && a.last === b.last && sameRow(a.row, b.row)
}
