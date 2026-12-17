/**
 * What the phone drawer's two pages of places are drawn from (`places-page.tsx` a machine's
 * projects, `machines-over.tsx` the account's machines): the top line (‹ one step up, the page's
 * name, which leads to its own page where it has one, and the one + that adds what the page
 * lists), a group of rows under its name, a row (its name over a soft line, a check on the one
 * in use), and the cut of a list too long to draw whole.
 */
import type { KeyboardEvent, ReactNode } from 'react'

import { IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { backPlaces } from './places-over.ts'
import { SearchField } from '../controls/fields.tsx'

/** Escape on a page of places: one step back, as the phone's Back. */
export function escapeBack(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  event.preventDefault()
  backPlaces()
}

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

/** The page's top line. */
export function PlacesHead(props: {
  /** One step up, named for a reader by where it leads. */
  readonly back: { readonly label: string; readonly run: () => void }
  readonly title: string
  /** A soft line under the title: the state of what the page is of. */
  readonly under?: string | undefined
  /** The title leads to the page of what it names. */
  readonly open?: (() => void) | undefined
  /** The one thing the page adds. */
  readonly add?: { readonly label: string; readonly run: () => void } | undefined
}) {
  const words = (
    <>
      <span className="lx-places-title-line">
        <span className="lx-places-title-name">{props.title}</span>
        {props.open ? <Icon name="chevron-right" size={16} className="lx-places-end" /> : null}
      </span>
      {props.under ? <span className="lx-places-detail">{props.under}</span> : null}
    </>
  )
  return (
    <div className="lx-places-head">
      <IconButton icon="chevron-left" label={props.back.label} onClick={props.back.run} />
      {props.open ? (
        <button
          type="button"
          className="lx-places-title"
          aria-label={`${props.title}, details`}
          onClick={props.open}
        >
          {words}
        </button>
      ) : (
        <span className="lx-places-title">{words}</span>
      )}
      {props.add ? (
        <IconButton icon="plus" label={props.add.label} onClick={props.add.run} />
      ) : null}
    </div>
  )
}
