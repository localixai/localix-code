/**
 * One line of the session list. In front, how its turn stands: a spinner while it works, a check
 * for a few minutes after it finished, else the harness's mark. Then the title, and under it the
 * harness and the folder; at the end a glyph in the warning tone when a question waits on the
 * person, else the time it last changed. No coloured dots (the lab's rule).
 */
import type { SessionRow as Row, TurnState } from '@localix-code/contracts'
import { memo } from 'react'
import type { ReactNode } from 'react'

import { HarnessIcon } from '../controls/harness-icon.tsx'
import { Icon } from '../icons/icon.tsx'
import { folderName } from '../lib/paths.ts'
import { timeLabel } from '../lib/time.ts'

/** How long a finished chat keeps its check before its mark returns. */
const JUST_DONE = 3 * 60_000

const LEAD: {
  readonly [S in TurnState]: (row: Row, now: number, icon: string | null) => ReactNode
} = {
  running: () => <span className="lx-spinner" role="img" aria-label="Working" />,
  waiting: (row, _now, icon) => <HarnessIcon svg={icon} name={row.harness?.name ?? ''} size={14} />,
  idle: (row, now, icon) =>
    now - row.updatedAt < JUST_DONE ? (
      <span className="lx-row-done" role="img" aria-label="Just finished">
        <Icon name="check" size={14} />
      </span>
    ) : (
      <HarnessIcon svg={icon} name={row.harness?.name ?? ''} size={14} />
    ),
}

const TRAIL: { readonly [S in TurnState]: (row: Row, now: number) => ReactNode } = {
  idle: (row, now) => <span className="lx-row-time">{timeLabel(row.updatedAt, now)}</span>,
  running: (row, now) => <span className="lx-row-time">{timeLabel(row.updatedAt, now)}</span>,
  waiting: () => (
    <span className="lx-row-waiting" role="img" aria-label="Waiting on you" title="Waiting on you">
      <Icon name="warn" size={12} />
    </span>
  ),
}

export interface SessionRowProps {
  readonly row: Row
  readonly now: number
  readonly icon: string | null
  readonly open: (row: Row) => void
  /** The folder's name is said only where chats of several folders mix. */
  readonly showFolder: boolean
}

export const SessionRow = memo(function SessionRow(props: SessionRowProps) {
  const { row, now, icon, open, showFolder } = props
  const title = row.title.trim() || 'Untitled chat'
  const folder = row.cwd && showFolder ? folderName(row.cwd) : null
  return (
    <li className="lx-session-row">
      <button type="button" className="lx-session-button" onClick={() => open(row)}>
        <span className="lx-row-lead">{LEAD[row.turn](row, now, icon)}</span>
        <span className="lx-row-body">
          <span className="lx-row-main">
            <span className="lx-row-title">{title}</span>
            {TRAIL[row.turn](row, now)}
          </span>
          {row.harness || folder ? (
            <span className="lx-row-meta">
              {row.harness ? <span className="lx-row-harness">{row.harness.name}</span> : null}
              {folder ? <span className="lx-row-folder">{folder}</span> : null}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  )
})
