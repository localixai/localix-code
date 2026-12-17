/**
 * The account's computers, the list a person manages them from (TERM-121, TERM-150): a search
 * field once there are more than a handful, then one row per computer (its name and its state in
 * words), each opening that computer's own page; Add Computer… is the list's
 * last row, or on a phone the top line's + (`title-bar.tsx`). Any number of machines: the query narrows the list,
 * nothing is cut.
 */
import { useState } from 'react'

import { Group, Row } from '../home/daemon-rows.tsx'
import { usePhoneWindow } from '../lib/screen.ts'
import type { MachineRow } from './machine-rows.ts'
import { isOwn, matching, REACHED, rowLine } from './machine-rows.ts'
import { SearchField } from '../controls/fields.tsx'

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
  const phone = usePhoneWindow()
  const add = props.add
  const open = props.open
  if (phone && shown.length > 0 && props.rows.length < SEARCH_FROM) {
    // Under a finger: the servers this device runs first, each row its name with its state aligned
    // at the end (matching Settings rows) and unreachable computers stepped back in soft ink.
    const groups = [
      { head: 'This device', rows: shown.filter(isOwn) },
      { head: 'Other computers', rows: shown.filter((row) => !isOwn(row)) },
    ].filter((group) => group.rows.length > 0)
    return (
      <>
        {groups.map((group, index) => (
          <Group key={group.head} {...(groups.length > 1 ? { head: group.head } : {})}>
            {group.rows.map((row) => {
              const phoneOwn = row.entry?.way === 'phone'
              const value = phoneOwn ? rowLine(row) : row.word
              const detail = phoneOwn ? undefined : row.said === '' ? undefined : row.said
              return (
                <Row
                  key={row.id}
                  name={row.name}
                  value={value}
                  {...(detail === undefined ? {} : { detail })}
                  faint={!REACHED[row.status]}
                  open={() => open(row.id)}
                />
              )
            })}
            {add && index === groups.length - 1 ? <Row name="Add Computer…" open={add} /> : null}
          </Group>
        ))}
      </>
    )
  }
  return (
    <>
      {props.rows.length >= SEARCH_FROM ? (
        <SearchField query={query} set={setQuery} label="Search computers" />
      ) : null}
      <Group>
        {shown.length === 0 ? (
          <p className="lx-quiet lx-panel-empty">
            {query ? 'No Matching Computers' : 'No Computers'}
          </p>
        ) : (
          shown.map((row) => (
            <Row
              key={row.id}
              name={row.name}
              {...(row.said === '' ? {} : { detail: row.said })}
              value={row.word}
              faint={!REACHED[row.status]}
              lead={
                <span className="lx-strip-dot" data-phase={DOTS[row.status]} aria-hidden="true" />
              }
              open={() => props.open(row.id)}
            />
          ))
        )}
        {add ? <Row name="Add Computer…" open={add} /> : null}
      </Group>
    </>
  )
}
