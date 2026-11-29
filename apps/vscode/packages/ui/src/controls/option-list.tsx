/**
 * A list of entries to pick from, used by every menu, picker and the composer's popup: optional
 * group headings, a glyph or image, a name with a dimmed detail, a check on the current one. The
 * active entry follows the pointer and the keys (`list-keys.ts`); the focus stays where the caller
 * keeps it, and `aria-activedescendant` names the active entry from there.
 */
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'

import { Icon } from '../icons/icon.tsx'

export interface ListEntry {
  readonly id: string
  readonly label: ReactNode
  readonly detail?: ReactNode
  readonly lead?: ReactNode
  /** The entry is the current value of a picker. */
  readonly checked?: boolean
  readonly disabled?: boolean
  readonly danger?: boolean
  /** Entries with the same group follow one heading, drawn where the group starts. */
  readonly group?: string | null
}

export interface OptionListProps {
  readonly entries: readonly ListEntry[]
  readonly active: number
  readonly setActive: (index: number) => void
  readonly pick: (index: number) => void
  readonly role: 'listbox' | 'menu'
  readonly label: string
  /** Prefixes each entry's element id, for `aria-activedescendant`. */
  readonly idPrefix: string
  readonly empty?: ReactNode
}

/** The text an entry is found by: its label when that is text, its detail and its group. */
function searchText(entry: ListEntry): string {
  const label = typeof entry.label === 'string' ? entry.label : entry.id
  const detail = typeof entry.detail === 'string' ? entry.detail : ''
  return `${label} ${detail} ${entry.id} ${entry.group ?? ''}`.toLowerCase()
}

/** The entries holding every word of the query, in their order (groups stay together). */
export function filterEntries(entries: readonly ListEntry[], query: string): readonly ListEntry[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0)
  if (words.length === 0) return entries
  return entries.filter((entry) => {
    const text = searchText(entry)
    return words.every((word) => text.includes(word))
  })
}

export const entryId = (prefix: string, index: number): string => `${prefix}-${index}`

function Heading({ text }: { readonly text: string }) {
  return (
    <div className="lx-list-heading" role="presentation">
      {text}
    </div>
  )
}

export function OptionList(props: OptionListProps) {
  const { entries, active, setActive, pick, role, label, idPrefix, empty } = props
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' })
  }, [active])
  if (entries.length === 0) return empty ? <div className="lx-list-empty">{empty}</div> : null
  const itemRole = role === 'menu' ? 'menuitem' : 'option'
  return (
    <div ref={box} className="lx-list" role={role} aria-label={label}>
      {entries.map((entry, index) => (
        <div key={entry.id} role="presentation">
          {entry.group && entry.group !== entries[index - 1]?.group ? (
            <Heading text={entry.group} />
          ) : null}
          <div
            id={entryId(idPrefix, index)}
            role={itemRole}
            aria-selected={role === 'listbox' ? index === active : undefined}
            aria-checked={
              role === 'menu' && entry.checked !== undefined ? entry.checked : undefined
            }
            aria-disabled={entry.disabled || undefined}
            data-active={index === active ? '' : undefined}
            data-danger={entry.danger ? '' : undefined}
            className="lx-list-entry"
            onMouseMove={() => (index === active ? undefined : setActive(index))}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => (entry.disabled ? undefined : pick(index))}
          >
            {entry.lead ? <span className="lx-list-lead">{entry.lead}</span> : null}
            <span
              className="lx-list-label"
              title={typeof entry.label === 'string' ? entry.label : undefined}
            >
              {entry.label}
            </span>
            {entry.detail ? <span className="lx-list-detail">{entry.detail}</span> : null}
            {entry.checked ? <Icon name="check" className="lx-list-check" /> : null}
          </div>
        </div>
      ))}
    </div>
  )
}
