/**
 * The account's machines, the list a person manages them from (TERM-121): a search field once
 * there are more than a handful, then one row per machine (its name, and in use, online or
 * offline with the way to it), each opening that machine's own page; Add Machine… is the list's
 * last row, or on a phone the top line's + (`title-bar.tsx`). Any number of machines: the query narrows the list,
 * nothing is cut.
 */
import { useState } from 'react'

import { Group, Row } from '../home/daemon-rows.tsx'
import { Icon } from '../icons/icon.tsx'
import { usePhoneWindow } from '../lib/screen.ts'
import type { MachineRow } from './machine-rows.ts'
import { isOwn, matching, rowLine } from './machine-rows.ts'

/** From how many machines the list offers its search. */
const SEARCH_FROM = 7

/** How a status shows as the strip's dot: green while reachable, faint while offline. */
const DOTS: { readonly [S in MachineRow['status']]: 'done' | undefined } = {
  here: 'done',
  online: 'done',
  offline: undefined,
}

export function MachineIndex(props: {
  readonly rows: readonly MachineRow[]
  readonly open: (id: string) => void
  readonly add?: (() => void) | undefined
}) {
  const [query, setQuery] = useState('')
  const shown = matching(props.rows, query)
  // A phone's top line holds Add Machine (its +); elsewhere it is the list's last row.
  const phone = usePhoneWindow()
  const add = phone ? undefined : props.add
  const open = props.open
  if (phone && shown.length > 0 && props.rows.length < SEARCH_FROM) {
    // Under a finger: the machines this device runs first, each row its name over one line of
    // words (its state, the way to it), as the drawer's Machines page lists them.
    const groups = [
      { head: 'This device', rows: shown.filter(isOwn) },
      { head: 'Other machines', rows: shown.filter((row) => !isOwn(row)) },
    ].filter((group) => group.rows.length > 0)
    return (
      <>
        {groups.map((group) => (
          <Group key={group.head} {...(groups.length > 1 ? { head: group.head } : {})}>
            {group.rows.map((row) => (
              <Row key={row.id} name={row.name} detail={rowLine(row)} open={() => open(row.id)} />
            ))}
          </Group>
        ))}
      </>
    )
  }
  return (
    <>
      {props.rows.length >= SEARCH_FROM ? (
        <label className="lx-search">
          <Icon name="search" />
          <input
            type="search"
            value={query}
            placeholder="Search machines"
            aria-label="Search machines"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => (event.key === 'Escape' && query ? setQuery('') : undefined)}
          />
        </label>
      ) : null}
      <Group>
        {shown.length === 0 ? (
          <p className="lx-quiet lx-panel-empty">
            {query ? 'No machine matches.' : 'No machines yet.'}
          </p>
        ) : (
          shown.map((row) => (
            <Row
              key={row.id}
              name={row.name}
              detail={row.said}
              value={row.word}
              lead={
                <span className="lx-strip-dot" data-phase={DOTS[row.status]} aria-hidden="true" />
              }
              open={() => props.open(row.id)}
            />
          ))
        )}
        {add ? <Row name="Add Machine…" open={add} /> : null}
      </Group>
    </>
  )
}
