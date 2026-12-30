/**
 * A list of entries to pick from, used by every menu, picker and the composer's popup: optional
 * group headings, a glyph or image, a name with a dimmed detail, a check on the current one. The
 * active entry follows the pointer and the keys (`list-keys.ts`); the focus stays where the caller
 * keeps it, and `aria-activedescendant` names the active entry from there.
 */
import type { MouseEvent, ReactNode } from 'react'
import { useEffect, useRef } from 'react'

import { matchesQuery } from '../lib/paths.ts'

export interface ListEntry {
  readonly id: string
  readonly label: ReactNode
  readonly detail?: ReactNode
  readonly lead?: ReactNode
  /** The keys that do the same, at the row's end as a menu shows them. */
  readonly keys?: string
  /** The entry is the current value of a picker. */
  readonly checked?: boolean
  readonly disabled?: boolean
  readonly danger?: boolean
  /** Still picked, but drawn quieter: what is no longer open (a history's closed tab). */
  readonly quiet?: boolean
  /** Entries with the same group follow one heading, drawn where the group starts. */
  readonly group?: string | null
  /** A hairline above it: the first of a group of a menu that has no headings. */
  readonly divided?: boolean
  /** Too many to read down: it shows only once something is looked for. */
  readonly sought?: boolean
}

export interface OptionListProps {
  readonly entries: readonly ListEntry[]
  readonly active: number
  readonly setActive: (index: number) => void
  readonly pick: (index: number) => void
  /** `none`: the caller's own box, which has the focus, is the menu; the list is its rows alone. */
  readonly role: 'listbox' | 'menu' | 'none'
  readonly label: string
  /** Prefixes each entry's element id, for `aria-activedescendant`. */
  readonly idPrefix: string
  readonly empty?: ReactNode
}

/** The text an entry is found by: its label when that is text, its detail and its group. */
function searchText(entry: ListEntry): string {
  const label = typeof entry.label === 'string' ? entry.label : entry.id
  const detail = typeof entry.detail === 'string' ? entry.detail : ''
  return `${label} ${detail} ${entry.id} ${entry.group ?? ''}`
}

/** The entries holding every word of the query, in their order (groups stay together). */
export function filterEntries(entries: readonly ListEntry[], query: string): readonly ListEntry[] {
  if (query.trim() === '')
    return entries.some(({ sought }) => sought) ? entries.filter(({ sought }) => !sought) : entries
  return entries.filter((entry) => matchesQuery(query, searchText(entry)))
}

/** What a row is by its list: in a menu that is the caller's box, one that may be checked says so. */
const rowRole = (role: OptionListProps['role'], entry: ListEntry) =>
  role === 'listbox'
    ? 'option'
    : role === 'none' && entry.checked !== undefined
      ? 'menuitemradio'
      : 'menuitem'

export const entryId = (prefix: string, index: number): string => `${prefix}-${index}`

function Heading({ text }: { readonly text: string }) {
  return (
    <div className="lx-list-heading" role="presentation">
      {text}
    </div>
  )
}

/** What stands over an entry: its group's heading where the group starts, or a hairline. */
function Above(props: { readonly entry: ListEntry; readonly before: ListEntry | undefined }) {
  const { entry, before } = props
  if (entry.group && entry.group !== before?.group) return <Heading text={entry.group} />
  if (entry.divided && before !== undefined) {
    return <div className="lx-list-divider" role="separator" />
  }
  return null
}

/** A name that is cut says itself whole in a tooltip; one read whole has none. */
function sayWhole({ currentTarget: name }: MouseEvent<HTMLElement>): void {
  if (name.scrollWidth > name.clientWidth) name.title = name.textContent
  else name.removeAttribute('title')
}

export function OptionList(props: OptionListProps) {
  const { entries, active, setActive, pick, role, label, idPrefix, empty } = props
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' })
  }, [active])
  if (entries.length === 0) return empty ? <div className="lx-list-empty">{empty}</div> : null
  return (
    <div ref={box} className="lx-list" role={role} aria-label={role === 'none' ? undefined : label}>
      {entries.map((entry, index) => (
        <div key={entry.id} role="presentation">
          <Above entry={entry} before={entries[index - 1]} />
          <div
            id={entryId(idPrefix, index)}
            role={rowRole(role, entry)}
            aria-selected={role === 'listbox' ? index === active : undefined}
            aria-checked={
              role !== 'listbox' && entry.checked !== undefined ? entry.checked : undefined
            }
            aria-disabled={entry.disabled || undefined}
            data-active={index === active ? '' : undefined}
            data-selected={entry.checked ? '' : undefined}
            data-danger={entry.danger ? '' : undefined}
            data-quiet={entry.quiet ? '' : undefined}
            className="lx-list-entry"
            onMouseMove={() => (index === active ? undefined : setActive(index))}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => (entry.disabled ? undefined : pick(index))}
          >
            {entry.lead ? <span className="lx-list-lead">{entry.lead}</span> : null}
            <span className="lx-list-label" onMouseEnter={sayWhole}>
              {entry.label}
            </span>
            {entry.detail ? <span className="lx-list-detail">{entry.detail}</span> : null}
            {entry.keys ? <span className="lx-list-keys">{entry.keys}</span> : null}
          </div>
        </div>
      ))}
    </div>
  )
}
