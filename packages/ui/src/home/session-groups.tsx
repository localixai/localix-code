/**
 * The chats in their day groups: a quiet heading and the rows under it, each row drawn once and
 * memoised, its harness's mark looked up once per list.
 */
import type { HarnessView, SessionRow as Row } from '@localix-code/contracts'
import { useMemo } from 'react'

import type { DayBucket } from '../lib/time.ts'
import type { SessionManage } from './session-manage.tsx'
import { SessionRow } from './session-row.tsx'

export interface SessionGroupsProps {
  readonly groups: readonly DayBucket<Row>[]
  readonly harnesses: readonly HarnessView[]
  readonly now: number
  readonly open: (row: Row) => void
  readonly showFolder: boolean
  /** Rename and delete from each row. */
  readonly manage?: SessionManage | undefined
}

export function SessionGroups(props: SessionGroupsProps) {
  const { groups, harnesses, now, open, showFolder, manage } = props
  const icons = useMemo(() => new Map(harnesses.map((h) => [h.id as string, h.icon])), [harnesses])
  return (
    <>
      {groups.map((group) => (
        <div key={group.group} className="lx-session-group">
          <h2 className="lx-group-label">{group.label}</h2>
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
              />
            ))}
          </ul>
        </div>
      ))}
    </>
  )
}
