/**
 * The account's machines, the list a person manages them from (TERM-121): a search field once
 * there are more than a handful, then one row per machine (its name, and in use, online or
 * offline with the way to it), each opening that machine's own page; Add Machine… is the list's
 * last row. Any number of machines: the query narrows the list,
 * nothing is cut.
 */
import { useState } from 'react'

import { Group, Row } from '../home/daemon-rows.tsx'
import { Icon } from '../icons/icon.tsx'
import type { MachineRow } from './machine-rows.ts'
import { matching } from './machine-rows.ts'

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
        {props.add ? <Row name="Add Machine…" open={props.add} /> : null}
      </Group>
    </>
  )
}
