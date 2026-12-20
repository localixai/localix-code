/**
 * The chats in their day groups: a quiet heading and the rows under it, each row drawn once and
 * memoised, its harness's mark looked up once per list.
 */
import type { HarnessView, SessionRow as Row } from '@localix-code/contracts'
import { useMemo } from 'react'

import type { DayBucket } from '../lib/time.ts'
import type { SessionManage } from './session-manage.tsx'
import type { WorkSessions } from './session-work.tsx'
import { SessionRow } from './session-row.tsx'

export interface SessionGroupsProps {
  /** Rows by day, or one group with no heading (`label` empty). */
  readonly groups: readonly Pick<DayBucket<Row>, 'label' | 'rows'>[]
  readonly harnesses: readonly HarnessView[]
  readonly now: number
  readonly open: (row: Row) => void
  readonly showFolder: boolean
  /** Rename and delete from each row. */
  readonly manage?: SessionManage | undefined
  /** A phone's list: each row's acts slide out from its end. */
  readonly swipe?: boolean | undefined
  /** Drawn in a workspace's side: its rows plain, the one shown marked. */
  readonly work?: WorkSessions | undefined
}

export function SessionGroups(props: SessionGroupsProps) {
  const { groups, harnesses, now, open, showFolder, manage, swipe, work } = props
  const icons = useMemo(() => new Map(harnesses.map((h) => [h.id as string, h.icon])), [harnesses])
  return (
    <>
      {groups.map((group) => (
        <div key={group.label} className="lx-session-group">
          {group.label ? <h2 className="lx-group-label">{group.label}</h2> : null}
          <ul className="lx-session-rows">
            {group.rows.map((row) => (
              <SessionRow
                key={row.id}
                row={row}
                now={now}
                icon={row.harness ? (icons.get(row.harness.id) ?? null) : null}
                open={open}
                showFolder={showFolder}
                manage={manage}
                swipe={swipe}
                work={work === undefined ? undefined : { on: work.chosen === row.id }}
              />
            ))}
          </ul>
        </div>
      ))}
    </>
  )
}
