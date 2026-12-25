/**
 * The open model picker's state: the rail's tab (opening on the current model's harness), the
 * provider chosen within it (none: all of them), the search, the zone and row the keys are on (`picker-keys.ts`), and what picking and starring
 * post. A pick sets the option (`option`; the new chat's host turns it into `draft.option`); a
 * model of another harness moves the chat there, which the core does, until the chat's first turn;
 * from then on it starts a new chat with that model (`session.new`, `elsewhere.ts`). A star posts
 * `model.favorite`; localixd keeps the list, the core asks it.
 */
import type { SessionId } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useMemo, useRef, useState } from 'react'

import { tabStops } from '../../controls/dialog-hooks.ts'
import { useHost } from '../../host.tsx'
import type { ModelFace } from '../picker-face.ts'
import type { Fresh } from './elsewhere.ts'
import type { ModelEntry } from './model-catalog.ts'
import type { ModelRows } from './model-rows.ts'
import { FAVOURITES, onlyProvider, providersOf, rowsFor } from './model-rows.ts'
import type { Act, KeyRoom, PickerFocus } from './picker-keys.ts'
import { keyName, pickerKey } from './picker-keys.ts'
import { ADD } from './pane.ts'

export interface ModelPickerInput {
  readonly session: SessionId
  readonly face: ModelFace
  readonly favourites: readonly string[]
  /** Closes the picker and gives the focus back to the composer. */
  readonly close: () => void
  /** The tabs whose models start a new chat (`elsewhere.ts`); null when none does. */
  readonly fresh?: Fresh | null
}

/** The tab ids on the rail: Favourites first (localixd keeps them for every client), the agents, then Add. */
const tabIdsOf = (face: ModelFace): string[] => [
  FAVOURITES,
  ...face.catalog.tabs.map((t) => t.id),
  ADD,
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

/** What picking and starring a model post: the option set (and the picker closed), a star. */
function useChoose({ session, face, close, fresh }: ModelPickerInput) {
  const host = useHost()
  const pick = (entry: ModelEntry) => {
    if (!entry.tab.available) return
    const harness = fresh?.tabs.has(entry.tab.id) ? harnessId(entry.tab.id) : null
    if (fresh && harness) {
      // Another agent's model in a chat that keeps its own: a new chat with it, in this folder.
      const model = { from: session, option: fresh.option, value: entry.value }
      host.post({ type: 'session.new', harness, cwd: null, prompt: null, model })
    } else if (entry.value !== face.entry?.value) {
      host.post({ type: 'option', session, option: face.option.id, value: entry.value })
    }
    close()
  }
  const star = (entry: ModelEntry, on: boolean) =>
    host.post({ type: 'model.favorite', value: entry.value, on })
  return { pick, star }
}

/** What the keys ask of the search field: where its caret is, and whether Tab has more to step to. */
function roomAt(box: HTMLInputElement): Pick<KeyRoom, 'caretAtStart' | 'beyond'> {
  const panel = box.closest('[role="dialog"]')
  return {
    caretAtStart: box.selectionStart === 0 && box.selectionEnd === 0,
    beyond: panel !== null && tabStops(panel).some((stop) => stop !== box),
  }
}

export function useModelPicker(input: ModelPickerInput) {
  const { face, favourites, close } = input
  const { pick, star } = useChoose(input)
  const tabs = useMemo(() => tabIdsOf(face), [face])
  const [query, setQueryNow] = useState('')
  const [provider, setProviderNow] = useState<string | null>(null)
  const [focus, setFocus] = useState<PickerFocus>(() => {
    const first = firstFocus(face, tabs)
    const rows = rowsFor(face.catalog, tabs[first.tab] ?? FAVOURITES, '', favourites)
    return { ...first, row: rowOf(rows, face.entry?.value) }
  })
  const field = useRef<HTMLInputElement>(null)
  const tab = tabs[focus.tab] ?? FAVOURITES
  const rows = useMemo(
    () => onlyProvider(rowsFor(face.catalog, tab, query, favourites), query ? null : provider),
    [face.catalog, tab, query, favourites, provider],
  )
  const providers = useMemo(() => providersOf(face.catalog, tab), [face.catalog, tab])
  /** Tab `index` with its list on the current model's row. */
  const landOn = (index: number, zone: PickerFocus['zone']): PickerFocus => {
    const shown = rowsFor(face.catalog, tabs[index] ?? FAVOURITES, '', favourites)
    return { zone, tab: index, row: rowOf(shown, face.entry?.value) }
  }
  const showTab = (index: number) => {
    setQueryNow('')
    setProviderNow(null)
    setFocus(landOn(index, 'list'))
  }
  /** One provider of the tab's, or all of them (null); the search clears. */
  const showProvider = (name: string | null) => {
    setQueryNow('')
    setProviderNow(name)
    const shown = onlyProvider(rowsFor(face.catalog, tab, '', favourites), name)
    setFocus((now) => ({ ...now, zone: 'list', row: rowOf(shown, face.entry?.value) }))
  }
  const acts: { readonly [A in Act]: (next: PickerFocus) => void } = {
    pick: (next) => {
      // On Add Agent the field searches the registry: Return picks no model behind it.
      const entry = tab === ADD ? undefined : rows.models[next.row]
      if (entry) pick(entry)
    },
    close,
    tab: (next) => {
      setProviderNow(null)
      setFocus(landOn(next.tab, next.zone))
    },
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const key = keyName({ ...event, isComposing: event.nativeEvent.isComposing })
    if (!key) return
    const room = { tabs: tabs.length, rows: rows.models.length, ...roomAt(event.currentTarget) }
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
  return {
    field,
    tabs,
    tab,
    query,
    setQuery,
    focus,
    rows,
    providers,
    provider,
    showProvider,
    pick,
    star,
    showTab,
    setRow,
    onKeyDown,
  }
}

export type ModelPicker = ReturnType<typeof useModelPicker>
