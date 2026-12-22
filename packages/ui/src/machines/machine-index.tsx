/**
 * The account's computers, the list a person manages them from (TERM-121, TERM-150): a search
 * field once there are more than a handful, then one row per computer (its name and its state in
 * words), each opening that computer's own page, where the window turns to it; Add Computer… is
 * the last row. Under a finger the servers this device runs stand first, in a group of their own.
 * Any number of computers: the query narrows the list, nothing is cut.
 */
import { useState } from 'react'

import { SearchField } from '../controls/fields.tsx'
import { Group, Row } from '../home/daemon-rows.tsx'
import { usePhoneWindow } from '../lib/screen.ts'
import type { MachineRow } from './machine-rows.ts'
import { isOwn, matching, REACHED } from './machine-rows.ts'

/** From how many computers the list offers its search. */
const SEARCH_FROM = 7

/** How a computer's tone shows as the strip's dot; an offline one's is the dot at rest. */
const DOTS: { readonly [T in MachineRow['tone']]: 'done' | 'waiting' | 'failed' | undefined } = {
  ok: 'done',
  warning: 'waiting',
  error: 'failed',
  offline: undefined,
}

/** One computer. A server this phone runs says its own state at the end (Running, Stopped,
 *  Installing 40%), in its host's words. */
function ComputerRow(props: { readonly row: MachineRow; readonly open: (id: string) => void }) {
  const { row } = props
  const server = row.entry?.way === 'phone' ? row.entry : null
  return (
    <Row
      name={row.name}
      value={server ? server.detail || 'Online' : row.word}
      {...(server || row.said === '' ? {} : { detail: row.said })}
      faint={!REACHED[row.status]}
      lead={<span className="lx-strip-dot" data-phase={DOTS[row.tone]} aria-hidden="true" />}
      open={() => props.open(row.id)}
    />
  )
}

/** The list's groups: this device's servers apart on a phone, one group anywhere else. */
function groupsOf(shown: readonly MachineRow[], phone: boolean) {
  if (!phone) return [{ head: 'Computers', rows: shown }]
  return [
    { head: 'This device', rows: shown.filter(isOwn) },
    { head: 'Other computers', rows: shown.filter((row) => !isOwn(row)) },
  ].filter((group) => group.rows.length > 0)
}

export function MachineIndex(props: {
  readonly rows: readonly MachineRow[]
  readonly open: (id: string) => void
  readonly add?: (() => void) | undefined
}) {
  const [query, setQuery] = useState('')
  const phone = usePhoneWindow()
  const { rows, open, add } = props
  const shown = matching(rows, query)
  const long = rows.length >= SEARCH_FROM
  const groups = groupsOf(shown, phone && !long)
  const last = add ? <Row name="Add Computer…" open={add} /> : null
  return (
    <>
      {long ? <SearchField query={query} set={setQuery} label="Search computers" /> : null}
      {shown.length === 0 ? (
        <Group>
          <p className="lx-quiet lx-panel-empty">
            {query ? 'No Matching Computers' : 'No Computers'}
          </p>
          {last}
        </Group>
      ) : (
        groups.map((group, index) => (
          <Group key={group.head} {...(groups.length > 1 ? { head: group.head } : {})}>
            {group.rows.map((row) => (
              <ComputerRow key={row.id} row={row} open={open} />
            ))}
            {index === groups.length - 1 ? last : null}
          </Group>
        ))
      )}
    </>
  )
}
