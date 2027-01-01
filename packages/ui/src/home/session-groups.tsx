/**
 * The chats in their day groups: a quiet heading and the rows under it, each row drawn once and
 * memoised.
 */
import type { HarnessView, SessionRow as Row } from '@localix-code/contracts'

import { svgOf } from '../controls/session-mark.tsx'
import type { DayBucket } from '../lib/time.ts'
import type { SessionManage } from './session-manage.tsx'
import type { WorkSessions } from './session-work.tsx'
import { SessionRow } from './session-row.tsx'

export interface SessionGroupsProps {
  readonly harnesses: readonly HarnessView[]
  /** Rows by day, or one group with no heading (`label` empty). */
  readonly groups: readonly Pick<DayBucket<Row>, 'label' | 'rows'>[]
  readonly now: number
  readonly open: (row: Row) => void
  readonly showFolder: boolean
  /** Rename and delete from each row. */
  readonly manage?: SessionManage | undefined
  /** Drawn in a workspace's side: its rows plain, the one shown marked. */
  readonly work?: WorkSessions | undefined
}

export function SessionGroups(props: SessionGroupsProps) {
  const { groups, harnesses, now, open, showFolder, manage, work } = props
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
                svg={svgOf(row, harnesses)}
                open={open}
                showFolder={showFolder}
                manage={manage}
                work={work === undefined ? undefined : { on: work.chosen === row.id }}
              />
            ))}
          </ul>
        </div>
      ))}
    </>
  )
}
