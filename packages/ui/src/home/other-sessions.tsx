/**
 * Other Sessions (TERM-135, owner 2026-12-15: "show only our work sessions"): the sessions
 * localixd found in an agent's own list, started in a terminal or another app, folded under one
 * line at the foot of the list, "12 Other Sessions", so the list above is the person's own work.
 * One is the person's own again while it is the one shown, while its agent works or asks, and
 * for good once they opened it here (`sessions-here.ts`); its origin is never rewritten. A session
 * kept from before localixd said where sessions came from stays among the person's own, as it was.
 * A search looks through both: the fold opens on what it finds there.
 */
import type { SessionOrigin, SessionRow as Row } from '@localix-code/contracts'

import { Fold } from '../controls/fold.tsx'
import { groupByDay } from '../lib/time.ts'
import type { SessionGroupsProps } from './session-groups.tsx'
import { SessionGroups } from './session-groups.tsx'

/** Whether a session of each origin is the person's own by that alone (LS-TYPE-3). */
const OWN_BY_ORIGIN: { readonly [O in SessionOrigin]: boolean } = {
  made: true,
  unknown: true,
  found: false,
}

/** The person's own rows and the others, each in the list's order. */
export interface SplitRows {
  readonly own: readonly Row[]
  readonly others: readonly Row[]
}

/** `rows` parted: the others are found ones not opened here, not shown and not at work. */
export function splitOthers(
  rows: readonly Row[],
  here: ReadonlySet<string>,
  shown: string | null,
): SplitRows {
  const own: Row[] = []
  const others: Row[] = []
  for (const row of rows) {
    const mine =
      OWN_BY_ORIGIN[row.origin] || here.has(row.id) || row.id === shown || row.turn !== 'idle'
    ;(mine ? own : others).push(row)
  }
  return { own, others }
}

/** "1 Other Session", "12 Other Sessions". */
export const othersName = (count: number): string =>
  `${count} Other Session${count === 1 ? '' : 's'}`

export function OtherSessions(
  props: Omit<SessionGroupsProps, 'groups'> & {
    readonly rows: readonly Row[]
    /** The search in the field: the fold opens on what it finds. */
    readonly query: string
  },
) {
  const { rows, query, ...groups } = props
  if (rows.length === 0) return null
  return (
    <Fold
      // A search opens it afresh; an empty one leaves it as the person last left it.
      key={query === '' ? 'all' : 'found'}
      className="lx-other-sessions"
      initialOpen={query !== ''}
      summary={<span className="lx-other-sessions-name">{othersName(rows.length)}</span>}
    >
      <SessionGroups {...groups} groups={groupByDay(rows, (row) => row.updatedAt, props.now)} />
    </Fold>
  )
}
