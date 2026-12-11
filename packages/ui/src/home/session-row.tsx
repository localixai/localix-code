/**
 * One line of the session list. In front, how its turn stands: a spinner while it works, a check
 * for a few minutes after it finished, else the harness's mark. Then the title, and under it what
 * waits ("Waiting on you"), else the harness and whether it is at work ("Working"), then the
 * folder; at the end a glyph in the warning tone when a question waits on the person, else the
 * time it last changed. No coloured dots (the lab's rule). Given `manage`, the row is renamed in
 * place (a double click on it) and has a menu (`session-manage.tsx`).
 */
import type { SessionRow as Row, TurnState } from '@localix-code/contracts'
import { memo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { HarnessIcon } from '../controls/harness-icon.tsx'
import { Icon } from '../icons/icon.tsx'
import { folderName } from '../lib/paths.ts'
import { timeLabel } from '../lib/time.ts'
import { useHold } from '../lib/use-hold.ts'
import type { SessionManage } from './session-manage.tsx'
import { RenameField, SessionMenu } from './session-manage.tsx'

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

/** The second line's first words: what waits, else the harness and whether it works. */
const STATE: { readonly [S in TurnState]: (row: Row) => string | null } = {
  waiting: () => 'Waiting on you',
  running: (row) => (row.harness ? `${row.harness.name} · Working` : 'Working'),
  idle: (row) => row.harness?.name ?? null,
}

export interface SessionRowProps {
  readonly row: Row
  readonly now: number
  readonly icon: string | null
  readonly open: (row: Row) => void
  /** The folder's name is said only where chats of several folders mix. */
  readonly showFolder: boolean
  /** Rename and delete from the row; absent, the row only opens its chat. */
  readonly manage?: SessionManage | undefined
}

function Meta(props: { readonly row: Row; readonly folder: string | null }) {
  const { row, folder } = props
  const state = STATE[row.turn](row)
  if (state === null && folder === null) return null
  return (
    <span className="lx-row-meta">
      {state === null ? null : (
        <span className="lx-row-harness" data-turn={row.turn}>
          {state}
        </span>
      )}
      {folder ? <span className="lx-row-folder">{folder}</span> : null}
    </span>
  )
}

export const SessionRow = memo(function SessionRow(props: SessionRowProps) {
  const { row, now, icon, open, showFolder, manage } = props
  const [renaming, setRenaming] = useState(false)
  const item = useRef<HTMLLIElement>(null)
  const hold = useHold(() =>
    item.current?.querySelector<HTMLButtonElement>('[data-session-menu]')?.click(),
  )
  const title = row.title.trim() || 'Untitled chat'
  const folder = row.cwd && showFolder ? folderName(row.cwd) : null
  const lead = <span className="lx-row-lead">{LEAD[row.turn](row, now, icon)}</span>
  if (renaming && manage) {
    return (
      <li className="lx-session-row">
        <div className="lx-session-button" data-renaming="">
          {lead}
          <span className="lx-row-body">
            <RenameField
              row={row}
              done={(given) => {
                setRenaming(false)
                if (given !== null) manage.rename(row, given)
              }}
            />
            <Meta row={row} folder={folder} />
          </span>
        </div>
      </li>
    )
  }
  return (
    <li ref={item} className="lx-session-row" data-managed={manage ? '' : undefined}>
      <button
        type="button"
        className="lx-session-button"
        onClick={(event) => (hold.held(event) ? undefined : open(row))}
        onDoubleClick={manage ? () => setRenaming(true) : undefined}
        {...(manage ? hold.pointer : {})}
      >
        {lead}
        <span className="lx-row-body">
          <span className="lx-row-main">
            <span className="lx-row-title">{title}</span>
            {TRAIL[row.turn](row, now)}
          </span>
          <Meta row={row} folder={folder} />
        </span>
      </button>
      {manage ? <SessionMenu row={row} manage={manage} rename={() => setRenaming(true)} /> : null}
    </li>
  )
})
