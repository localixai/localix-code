/**
 * One row of the conversation, drawn by its kind through registries typed over the unions
 * (LS-TYPE-3): a lone item by its item kind, a chain by its activity line. Rows are memoised by
 * their item, so a streaming reply re-renders only itself.
 */
import type { FC } from 'react'
import { memo } from 'react'

import type { LoneItem, Row, Step } from '../lib/rows.ts'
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
}, sameRow)

type Props = { row: Row; fresh: boolean; last?: boolean }

function sameStep(a: Step, b: Step): boolean {
  if (a === b) return true
  if ('thought' in a && 'thought' in b) return a.thought === b.thought
  if ('tool' in a && 'tool' in b) {
    return (
      a.tool === b.tool &&
      a.children.length === b.children.length &&
      a.children.every((child, at) => child === b.children[at])
    )
  }
  return false
}

function sameSteps(a: readonly Step[], b: readonly Step[]): boolean {
  return (
    a.length === b.length &&
    a.every((step, at) => {
      const other = b[at]
      return other !== undefined && sameStep(step, other)
    })
  )
}

function sameRow(a: Props, b: Props): boolean {
  if (a.fresh !== b.fresh || a.last !== b.last || a.row.id !== b.row.id) return false
  if ('item' in a.row && 'item' in b.row) return a.row.item === b.row.item
  if ('steps' in a.row && 'steps' in b.row) return sameSteps(a.row.steps, b.row.steps)
  if ('subagent' in a.row && 'subagent' in b.row) return a.row.subagent === b.row.subagent
  return false
}
