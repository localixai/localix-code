/**
 * One line of the session list. In front, the harness's mark, or a spinner while it works: which
 * agent a chat is with stays in view, and opening a chat never changes its row. Then the title, and under it what
 * waits ("Waiting on you"), else the harness outside a workspace's side (the leading mark and
 * spinner already say which agent is running), then the
 * folder; at the end a glyph in the warning tone when a question waits on the person, else the
 * time it last changed. No coloured dots (the lab's rule). Given `manage`, the row is renamed in
 * place (a double click on it) and has a menu (`session-manage.tsx`); in a phone's list (`swipe`)
 * its acts slide out from its end instead (`SwipeRow`, TERM-155): Stop while it works, Rename,
 * and Delete in the error tone.
 */
import type { SessionRow as Row, TurnState } from '@localix-code/contracts'
import { memo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { HarnessIcon } from '../controls/harness-icon.tsx'
import type { SwipeAct } from '../controls/swipe-row.tsx'
import { SwipeRow } from '../controls/swipe-row.tsx'
import { useOptionalHost } from '../host.tsx'
import { Icon } from '../icons/icon.tsx'
import { folderName } from '../lib/paths.ts'
import { timeLabel } from '../lib/time.ts'
import { useDragSource } from '../drag/use-drag.ts'
import { useHold } from '../lib/use-hold.ts'
import type { SessionManage } from './session-manage.tsx'
import { RenameField, SessionMenu } from './session-manage.tsx'

const agentMark = (row: Row, icon: string | null): ReactNode =>
  row.harness ? (
    <HarnessIcon svg={icon} name={row.harness.name} size={14} />
  ) : (
    <Icon name="chat" size={14} />
  )

const LEAD: {
  readonly [S in TurnState]: (row: Row, now: number, icon: string | null) => ReactNode
} = {
  running: () => <span className="lx-spinner" role="img" aria-label="Working" />,
  waiting: (row, _now, icon) => agentMark(row, icon),
  idle: (row, _now, icon) => agentMark(row, icon),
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

/** In a workspace's side a session leads with its harness's mark, as everywhere, so which agent
 *  ran it reads at a glance; one at work or waiting says so, with no time. */
const WORK_TRAIL: { readonly [S in TurnState]: (row: Row, now: number) => ReactNode } = {
  ...TRAIL,
  idle: () => null,
  running: () => null,
}

/** A turn with nothing to tell: no second line in a workspace's side (the spinner marks work). */
const QUIET: { readonly [S in TurnState]: boolean } = { idle: true, running: true, waiting: false }

/** The second line's first words: what waits, else the harness (running reads from the spinner). */
const STATE: { readonly [S in TurnState]: (row: Row) => string | null } = {
  waiting: () => 'Waiting on you',
  running: (row) => row.harness?.name ?? null,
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
  /** Drawn in a workspace's side (`session-work.tsx`): `on` when its chat is the one shown. */
  readonly work?: { readonly on: boolean } | undefined
  /** In a phone's list: the acts slide out from the row's end in place of its menu. */
  readonly swipe?: boolean | undefined
}

/** Whether a chat in this state may be stopped: only one at work. */
const STOPS: { readonly [S in TurnState]: boolean } = {
  running: true,
  waiting: false,
  idle: false,
}

/** A phone row's acts, in the order they slide out. */
function swipeActs(row: Row, manage: SessionManage, rename: () => void): SwipeAct[] {
  const stop: SwipeAct[] = STOPS[row.turn]
    ? [{ label: 'Stop', icon: 'stop', run: () => manage.stop(row) }]
    : []
  return [
    ...stop,
    { label: 'Rename', icon: 'edit', run: rename },
    { label: 'Delete', icon: 'trash', run: () => manage.remove(row), danger: true },
  ]
}

function Meta(props: {
  readonly row: Row
  readonly folder: string | null
  readonly work: boolean
}) {
  const { row, folder } = props
  // A quiet session in a workspace's side says no second line: its harness is no news.
  const state = props.work && QUIET[row.turn] ? null : STATE[row.turn](row)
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

/** The row's face, the button that opens its chat: a press opens it, a double click renames it
 *  where it is managed, and a long press opens its menu unless its acts slide out. */
function RowButton(
  props: SessionRowProps & { readonly rename: () => void; readonly menu: boolean },
) {
  const { row, now, icon, open, showFolder, manage, work, menu } = props
  const host = useOptionalHost()
  const face = useRef<HTMLButtonElement>(null)
  const hold = useHold(() =>
    face.current?.closest('li')?.querySelector<HTMLButtonElement>('[data-session-menu]')?.click(),
  )
  const title = titleOf(row)
  // A session drags as itself (`drag/`): its title where a drop takes text.
  const drag = useDragSource(() => ({
    payload: { session: { id: row.id, title } },
    names: [title],
    folder: false,
  }))
  const folder = row.cwd && showFolder ? folderName(row.cwd) : null
  const trails = work ? WORK_TRAIL : TRAIL
  return (
    <button
      ref={face}
      type="button"
      className="lx-session-button"
      onClick={(event) => (hold.held(event) ? undefined : open(row))}
      onDoubleClick={manage ? props.rename : undefined}
      {...(menu ? hold.pointer : {})}
      onPointerDown={(event) => {
        if (menu) hold.pointer.onPointerDown(event)
        if (event.button === 0 && !work?.on && host) {
          host.post({ type: 'session.open', id: row.id })
        }
      }}
      onContextMenu={menu ? hold.onContextMenu : undefined}
      {...drag}
    >
      <span className="lx-row-lead">{LEAD[row.turn](row, now, icon)}</span>
      <span className="lx-row-body">
        <span className="lx-row-main">
          <span className="lx-row-title">{title}</span>
          {trails[row.turn](row, now)}
        </span>
        <Meta row={row} folder={folder} work={work !== undefined} />
      </span>
    </button>
  )
}

/** The row while its title is typed over in place. */
function Renaming(props: {
  readonly row: Row
  readonly lead: ReactNode
  readonly meta: ReactNode
  readonly done: (given: string | null) => void
}) {
  return (
    <li className="lx-session-row">
      <div className="lx-session-button" data-renaming="">
        {props.lead}
        <span className="lx-row-body">
          <RenameField row={props.row} done={props.done} />
          {props.meta}
        </span>
      </div>
    </li>
  )
}

const titleOf = (row: Row): string => row.title.trim() || 'Untitled session'

export const SessionRow = memo(function SessionRow(props: SessionRowProps) {
  const { row, manage, work } = props
  const [renaming, setRenaming] = useState(false)
  const rename = () => setRenaming(true)
  if (renaming && manage) {
    const folder = row.cwd && props.showFolder ? folderName(row.cwd) : null
    return (
      <Renaming
        row={row}
        lead={<span className="lx-row-lead">{LEAD[row.turn](row, props.now, props.icon)}</span>}
        meta={<Meta row={row} folder={folder} work={work !== undefined} />}
        done={(given) => {
          setRenaming(false)
          if (given !== null) manage.rename(row, given)
        }}
      />
    )
  }
  const swiped = manage !== undefined && props.swipe === true
  const button = <RowButton {...props} rename={rename} menu={manage !== undefined && !swiped} />
  return (
    <li
      className="lx-session-row"
      data-managed={manage ? '' : undefined}
      data-on={work?.on || undefined}
    >
      {manage && swiped ? (
        <SwipeRow label={titleOf(row)} acts={swipeActs(row, manage, rename)}>
          {button}
        </SwipeRow>
      ) : (
        button
      )}
      {manage && !swiped ? <SessionMenu row={row} manage={manage} rename={rename} /> : null}
    </li>
  )
})
