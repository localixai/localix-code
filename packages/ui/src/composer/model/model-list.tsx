/**
 * The model picker's two columns: the rail (Favourites, then a tab per harness by its mark, a
 * harness that cannot run greyed) and the list of the tab's models, each row its name, a dim
 * description, the check on the current one and a star that shows on hover (always, once
 * starred). The focus stays in the search field; the active row and tab follow the keys and the
 * pointer, and `aria-activedescendant` names the row.
 */
import { useEffect, useRef } from 'react'

import { HarnessIcon } from '../../controls/harness-icon.tsx'
import { Codicon } from '../../icons/icon.tsx'
import type { HarnessTab, ModelEntry } from './model-catalog.ts'
import type { ModelRows } from './model-rows.ts'
import { FAVOURITES } from './model-rows.ts'

export const rowId = (prefix: string, index: number): string => `${prefix}-m${index}`

export interface RailProps {
  readonly tabs: readonly string[]
  readonly harnesses: readonly HarnessTab[]
  readonly selected: number
  /** The keys are on the rail. */
  readonly focused: boolean
  readonly select: (index: number) => void
  /** Opens the agents panel, to add or sign in an agent; none where no panels are drawn. */
  readonly manage?: (() => void) | null
}

export function ModelRail({ tabs, harnesses, selected, focused, select, manage }: RailProps) {
  return (
    <div className="lx-model-rail">
      <div
        className="lx-model-tabs"
        role="tablist"
        aria-label="Harnesses"
        aria-orientation="vertical"
      >
        {tabs.map((id, index) => {
          const harness = harnesses.find((each) => each.id === id)
          const name = harness?.name ?? 'Favourites'
          return (
            <button
              key={id}
              type="button"
              role="tab"
              tabIndex={-1}
              className="lx-model-tab"
              aria-selected={index === selected}
              aria-label={name}
              title={harness?.hint ?? name}
              data-focused={focused && index === selected ? '' : undefined}
              data-off={harness && !harness.available ? '' : undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(index)}
            >
              {id === FAVOURITES ? (
                <Codicon name={index === selected ? 'star-full' : 'star-empty'} size={15} />
              ) : (
                <HarnessIcon svg={harness?.icon ?? null} name={name} size={16} />
              )}
            </button>
          )
        })}
      </div>
      {manage ? (
        <button
          type="button"
          className="lx-model-tab lx-model-manage"
          aria-label="Manage Agents"
          title="Manage Agents"
          onMouseDown={(event) => event.preventDefault()}
          onClick={manage}
        >
          <Codicon name="add" size={15} />
        </button>
      ) : null}
    </div>
  )
}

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
}

interface RowProps {
  readonly entry: ModelEntry
  readonly suffix: string | null
  readonly index: number
  readonly list: ListProps
}

function ModelRowView({ entry, suffix, index, list }: RowProps) {
  const starred = list.favourites.includes(entry.value)
  const off = !entry.tab.available
  return (
    <div
      id={rowId(list.idPrefix, index)}
      role="option"
      aria-selected={entry.value === list.current}
      aria-disabled={off || undefined}
      className="lx-model-row"
      data-active={index === list.active ? '' : undefined}
      title={off ? (entry.tab.hint ?? undefined) : (entry.description ?? entry.name)}
      onMouseMove={() => (index === list.active ? undefined : list.setActive(index))}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => list.pick(entry)}
    >
      <span className="lx-model-name">{entry.name}</span>
      {entry.description && !suffix ? (
        <span className="lx-model-desc">{entry.description}</span>
      ) : null}
      {suffix ? <span className="lx-model-suffix">{suffix}</span> : null}
      {list.star ? (
        <button
          type="button"
          tabIndex={-1}
          className="lx-model-star"
          data-on={starred ? '' : undefined}
          aria-label={starred ? 'Remove from favourites' : 'Add to favourites'}
          title={starred ? 'Remove from favourites' : 'Add to favourites'}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.stopPropagation()
            list.star?.(entry, !starred)
          }}
        >
          <Codicon name={starred ? 'star-full' : 'star-empty'} size={13} />
        </button>
      ) : null}
      <span className="lx-model-check" aria-hidden="true">
        {entry.value === list.current ? <Codicon name="check" size={16} /> : null}
      </span>
    </div>
  )
}

export function ModelList(list: ListProps) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' })
  }, [list.active, list.rows])
  // On open the current model is brought to the middle, however far down its harness's list.
  useEffect(() => {
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' })
  }, [])
  if (list.rows.models.length === 0) {
    return <div className="lx-model-empty">{list.empty}</div>
  }
  let index = 0
  return (
    <div ref={box} className="lx-model-list" role="listbox" aria-label="Models">
      {list.rows.groups.map((group) => (
        <div key={group.name ?? ''} role="group" aria-label={group.name ?? undefined}>
          {group.name ? <div className="lx-model-group">{group.name}</div> : null}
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
