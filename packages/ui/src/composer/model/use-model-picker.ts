/**
 * The open model picker's state: the rail's tab (opening on the current model's harness), the
 * search, the zone and row the keys are on (`picker-keys.ts`), and what picking and starring
 * post. A pick sets the option (`option`; the new chat's host turns it into `draft.option`); a
 * model of another harness moves the chat there, which the core does. A star posts
 * `model.favorite`; the host keeps the list.
 */
import type { SessionId } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useMemo, useRef, useState } from 'react'

import { useCan } from '../../abilities.tsx'
import { useHost } from '../../host.tsx'
import type { ModelFace } from '../picker-face.ts'
import type { ModelEntry } from './model-catalog.ts'
import type { ModelRows } from './model-rows.ts'
import { FAVOURITES, rowsFor } from './model-rows.ts'
import type { Act, PickerFocus } from './picker-keys.ts'
import { keyName, pickerKey } from './picker-keys.ts'

export interface ModelPickerInput {
  readonly session: SessionId
  readonly face: ModelFace
  readonly favourites: readonly string[]
  /** Closes the picker and gives the focus back to the composer. */
  readonly close: () => void
}

/** The tab ids on the rail, Favourites first where the host keeps a person's favourites. */
const tabIdsOf = (face: ModelFace, starrable: boolean): string[] => [
  ...(starrable ? [FAVOURITES] : []),
  ...face.catalog.tabs.map((t) => t.id),
]

function firstFocus(face: ModelFace, tabs: readonly string[]): PickerFocus {
  const tab = Math.max(0, tabs.indexOf(face.tab?.id ?? FAVOURITES))
  return { zone: 'list', tab, row: 0 }
}

/** The current model's row on a list, else the first. */
const rowOf = (rows: ModelRows, value: string | undefined): number =>
  Math.max(
    0,
    rows.models.findIndex((entry) => entry.value === value),
  )

export function useModelPicker({ session, face, favourites, close }: ModelPickerInput) {
  const host = useHost()
  const starrable = useCan('model.favorite')
  const tabs = useMemo(() => tabIdsOf(face, starrable), [face, starrable])
  const [query, setQueryNow] = useState('')
  const [focus, setFocus] = useState<PickerFocus>(() => {
    const first = firstFocus(face, tabs)
    const rows = rowsFor(face.catalog, tabs[first.tab] ?? FAVOURITES, '', favourites)
    return { ...first, row: rowOf(rows, face.entry?.value) }
  })
  const field = useRef<HTMLInputElement>(null)
  const tab = tabs[focus.tab] ?? FAVOURITES
  const rows = useMemo(
    () => rowsFor(face.catalog, tab, query, favourites),
    [face.catalog, tab, query, favourites],
  )
  const pick = (entry: ModelEntry) => {
    if (!entry.tab.available) return
    if (entry.value !== face.entry?.value) {
      host.post({ type: 'option', session, option: face.option.id, value: entry.value })
    }
    close()
  }
  const star = starrable
    ? (entry: ModelEntry, on: boolean) =>
        host.post({ type: 'model.favorite', value: entry.value, on })
    : null
  /** Tab `index` with its list on the current model's row. */
  const landOn = (index: number, zone: PickerFocus['zone']): PickerFocus => {
    const shown = rowsFor(face.catalog, tabs[index] ?? FAVOURITES, '', favourites)
    return { zone, tab: index, row: rowOf(shown, face.entry?.value) }
  }
  const showTab = (index: number) => {
    setQueryNow('')
    setFocus(landOn(index, 'list'))
  }
  const acts: { readonly [A in Act]: (next: PickerFocus) => void } = {
    pick: (next) => {
      const entry = rows.models[next.row]
      if (entry) pick(entry)
    },
    close,
    tab: (next) => setFocus(landOn(next.tab, next.zone)),
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const key = keyName({ ...event, isComposing: event.nativeEvent.isComposing })
    if (!key) return
    const input = event.currentTarget
    const caretAtStart = input.selectionStart === 0 && input.selectionEnd === 0
    const room = { tabs: tabs.length, rows: rows.models.length, caretAtStart }
    const outcome = pickerKey(focus, key, room)
    if (!outcome) return
    event.preventDefault()
    event.stopPropagation()
    setFocus(outcome.focus)
    if (outcome.act) acts[outcome.act](outcome.focus)
  }
  const setQuery = (text: string) => {
    setQueryNow(text)
    setFocus((now) => ({ ...now, zone: 'list', row: 0 }))
  }
  const setRow = (row: number) => setFocus((now) => ({ ...now, zone: 'list', row }))
  return { field, tabs, tab, query, setQuery, focus, rows, pick, star, showTab, setRow, onKeyDown }
}

export type ModelPicker = ReturnType<typeof useModelPicker>
