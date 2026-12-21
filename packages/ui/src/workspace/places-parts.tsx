/**
 * What the sheet of where the person works is drawn from (`where-sheet.tsx`): a group of rows, a
 * row (its name over a soft line, the one in use marked), the field that finds one, and the cut
 * of a list too long to draw whole.
 */
import type { ReactNode } from 'react'

import { IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { SearchField } from '../controls/fields.tsx'

/** The rows a group shows before it says how many more there are. */
export const PLACES_SHOWN = 30

/** The rows holding every word of `query` in their words, the first `shown` of them, and how
 *  many hold it in all. */
export function placesFound<T>(
  rows: readonly T[],
  query: string,
  words: (row: T) => string,
  shown = PLACES_SHOWN,
): { readonly rows: readonly T[]; readonly total: number } {
  const asked = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found =
    asked.length === 0
      ? rows
      : rows.filter((row) => {
          const text = words(row).toLowerCase()
          return asked.every((word) => text.includes(word))
        })
  return { rows: found.slice(0, shown), total: found.length }
}

/** A row's words: its name, and a soft second line where it has one. */
function Words(props: { readonly label: string; readonly detail?: string | undefined }) {
  return (
    <span className="lx-places-words">
      <span className="lx-places-name">{props.label}</span>
      {props.detail ? <span className="lx-places-detail">{props.detail}</span> : null}
    </span>
  )
}

/** One row: its words, optional trailing value/check/chevron, and an optional visible sibling
 *  action button (e.g. Manage on a computer row). `faint` dims unreachable items. */
export function PlaceRow(props: {
  readonly label: string
  readonly detail?: string | undefined
  readonly value?: string | undefined
  readonly current?: boolean
  readonly trailing?: 'chevron'
  readonly faint?: boolean
  readonly run: () => void
  readonly act?: { readonly label: string; readonly icon: IconName; readonly run: () => void }
}) {
  const row = (
    <button
      type="button"
      className="lx-places-row"
      aria-current={props.current ? 'true' : undefined}
      data-faint={props.faint ? '' : undefined}
      onClick={props.run}
    >
      <Words label={props.label} detail={props.detail} />
      {props.value ? <span className="lx-places-value">{props.value}</span> : null}
      {props.trailing === 'chevron' ? (
        <Icon name="chevron-right" size={16} className="lx-places-end" />
      ) : null}
    </button>
  )
  if (!props.act) return row
  return (
    <div className="lx-places-item">
      {row}
      <IconButton icon={props.act.icon} label={props.act.label} onClick={props.act.run} />
    </div>
  )
}

/** Under a group cut short: how many it holds, and that the field finds the rest. */
export function PlacesMore(props: { readonly shown: number; readonly total: number }) {
  if (props.total <= props.shown) return null
  return (
    <p className="lx-places-none">
      {props.shown} of {props.total.toLocaleString()} shown. Find the rest by name.
    </p>
  )
}

/** A group of rows under its name; `bare` where the page's own name already says it. */
export function PlacesGroup(props: {
  readonly name: string
  readonly bare?: boolean
  readonly children: ReactNode
}) {
  return (
    <section className="lx-places-group" aria-label={props.name}>
      {props.bare ? null : <h3 className="lx-places-group-name">{props.name}</h3>}
      <div className="lx-places-rows">{props.children}</div>
    </section>
  )
}

/** The field that finds a row by its words; Escape empties it before it leaves the page. */
export function PlacesFind(props: {
  readonly label: string
  readonly query: string
  readonly set: (query: string) => void
}) {
  return (
    <SearchField
      query={props.query}
      set={props.set}
      label={props.label}
      className="lx-places-find"
    />
  )
}
