/**
 * The model picker's list: the tab's models under their providers' names, each header staying at
 * the top while its models scroll under it; each row its name, a dim description, the check on
 * the current one and a star that shows on hover (always, once starred), the star beside the
 * row's option so assistive tools can press it. The focus stays in the
 * search field; the active row follows the keys and the pointer, and `aria-activedescendant`
 * names it. The side beside it is `model-sidebar.tsx`.
 */
import { useEffect, useRef } from 'react'

import { IconButton } from '../../controls/button.tsx'
import { Codicon } from '../../icons/icon.tsx'
import { showRow } from '../../lib/scroll-own.ts'
import type { ModelEntry } from './model-catalog.ts'
import type { ModelRows } from './model-rows.ts'

export const rowId = (prefix: string, index: number): string => `${prefix}-m${index}`

export interface ListProps {
  readonly rows: ModelRows
  readonly active: number
  readonly current: string | null
  readonly favourites: readonly string[]
  readonly idPrefix: string
  readonly empty: string
  readonly setActive: (index: number) => void
  readonly pick: (entry: ModelEntry) => void
  /** Stars a model; null where the host keeps no favourites, and no star is drawn. */
  readonly star: ((entry: ModelEntry, on: boolean) => void) | null
  /** Whether picking a row starts a new chat, said on the row where its tab does not say it. */
  readonly starts?: (entry: ModelEntry) => boolean
}

interface RowProps {
  readonly entry: ModelEntry
  readonly suffix: string | null
  readonly index: number
  readonly list: ListProps
}

/** A row's tooltip: what keeps it off, that it starts a new chat, else what it is. */
function rowTitle(entry: ModelEntry, off: boolean, starts: boolean): string | undefined {
  if (off) return entry.tab.hint ?? undefined
  if (starts) return `${entry.name}: starts a new chat with ${entry.tab.name}`
  return entry.description ?? entry.name
}

function ModelRowView({ entry, suffix, index, list }: RowProps) {
  const starred = list.favourites.includes(entry.value)
  const off = !entry.tab.available
  const starts = list.starts?.(entry) === true
  // Where it comes from and that it starts a new chat are one line at the row's end, so every
  // row's ends at one edge (two each pushed to the end would share the room between them).
  const where = [suffix, starts ? 'New chat' : null].filter(Boolean).join(' · ')
  const selected = entry.value === list.current
  // The row is no item of its own to assistive tools: it holds the option and, beside it, the
  // star, since what an option holds is read as its words and never offered as a control.
  return (
    <div
      role="none"
      className="lx-model-row"
      data-active={index === list.active ? '' : undefined}
      data-selected={selected ? '' : undefined}
      data-off={off ? '' : undefined}
      onMouseMove={() => (index === list.active ? undefined : list.setActive(index))}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => list.pick(entry)}
    >
      <div
        id={rowId(list.idPrefix, index)}
        role="option"
        aria-selected={selected}
        aria-disabled={off || undefined}
        className="lx-model-option"
        title={rowTitle(entry, off, starts)}
      >
        <span className="lx-model-name">{entry.name}</span>
        {entry.description && !suffix ? (
          <span className="lx-model-desc">{entry.description}</span>
        ) : null}
        {where ? <span className="lx-model-suffix">{where}</span> : null}
      </div>
      {list.star ? (
        <IconButton
          mark={<Codicon name={starred ? 'star-full' : 'star-empty'} size={13} />}
          label={starred ? 'Remove from favourites' : 'Add to favourites'}
          size="sm"
          tabIndex={-1}
          className="lx-model-star"
          data-on={starred ? '' : undefined}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.stopPropagation()
            list.star?.(entry, !starred)
          }}
        />
      ) : null}
    </div>
  )
}

export function ModelList(list: ListProps) {
  const box = useRef<HTMLDivElement>(null)
  const show = (which: string, place: 'middle' | 'nearest') => {
    const row = box.current?.querySelector(which)
    if (box.current && row) showRow(box.current, row, place)
  }
  // A list the keys come to stays where the person left it; it follows them from there.
  const before = useRef(list.active)
  useEffect(() => {
    if (before.current >= 0) show('[data-active]', 'nearest')
    before.current = list.active
  }, [list.active, list.rows])
  // On open the current model is brought to the middle, however far down its harness's list.
  useEffect(() => {
    show('[aria-selected="true"]', 'middle')
  }, [])
  if (list.rows.models.length === 0) {
    return <div className="lx-model-empty">{list.empty}</div>
  }
  let index = 0
  // No stop of Tab, which a browser makes of what scrolls and holds none: its keys are the search's.
  return (
    <div ref={box} className="lx-model-list" role="listbox" aria-label="Models" tabIndex={-1}>
      {list.rows.groups.map((group) => (
        <div key={group.name ?? ''} role="group" aria-label={group.name ?? undefined}>
          {group.name ? (
            <div className="lx-model-group">
              <span>{group.name}</span>
              <span className="lx-model-group-count">{group.rows.length}</span>
            </div>
          ) : null}
          {group.rows.map((row) => {
            const at = index
            index += 1
            return (
              <ModelRowView
                key={row.entry.value}
                entry={row.entry}
                suffix={row.suffix}
                index={at}
                list={list}
              />
            )
          })}
        </div>
      ))}
    </div>
  )
}
