/**
 * One agent's page of the model picker (`model-panel.tsx`): its models under a row of its
 * providers, or what the agent needs first (`pane.ts`, `model-panes.tsx`). The page in use follows
 * the search, the keys and the chosen provider; one beside it, drawn for a finger that turns to it
 * (`model-pages.tsx`), shows the same agent as it opens.
 */
import type { FC, ReactNode } from 'react'
import { useMemo } from 'react'

import { useAgents } from '../../agents-context.tsx'
import { useSheetStack } from '../../controls/sheet-stack.tsx'
import { AgentMoreProviders, waysOf } from '../../home/agent-sign-in.tsx'
import type { ModelFace } from '../picker-face.ts'
import type { Fresh } from './elsewhere.ts'
import { ModelList } from './model-list.tsx'
import type { PaneProps } from './model-panes.tsx'
import { PANES } from './model-panes.tsx'
import { ModelProviders } from './model-providers.tsx'
import { FAVOURITES, providersOf, rowsFor } from './model-rows.ts'
import type { Pane } from './pane.ts'
import { ADD, paneOf } from './pane.ts'
import type { ModelPicker } from './use-model-picker.ts'

export interface PageProps {
  readonly picker: ModelPicker
  readonly face: ModelFace
  readonly favourites: readonly string[]
  readonly close: () => void
  readonly fresh: Fresh | null
  /** The start of its rows' ids, its own on every page. */
  readonly idPrefix: string
}

function emptyText(tab: string, query: string, face: ModelFace): string {
  if (query.trim() !== '') return 'No model matches'
  if (tab === FAVOURITES) return 'No favourites yet: star a model to keep it here'
  const harness = face.catalog.tabs.find((each) => each.id === tab)
  return harness?.hint ?? 'No models'
}

/** Over a tab whose models start a new chat, the one quiet line that says so. */
function FreshNote(props: {
  readonly tab: string
  readonly face: ModelFace
  readonly fresh: Fresh | null
}) {
  const { tab, face, fresh } = props
  if (!fresh?.tabs.has(tab)) return null
  const name = face.catalog.tabs.find((each) => each.id === tab)?.name ?? tab
  return <p className="lx-model-fresh">A model of {name} starts a new chat</p>
}

/** The pane the tab shows, or the models while a search runs. */
function usePane(tab: string, query: string, face: ModelFace): Pane {
  const { agents, harnesses } = useAgents()
  const models = face.catalog.entries.filter((entry) => entry.tab.id === tab).length
  // A search shows the models it finds; on Add Agent the one field searches the registry.
  if (query.trim() !== '' && tab !== ADD) return { kind: 'models' }
  return paneOf({ tab, agents, harnesses, models })
}

/** The pane drawn by its kind; the models pane draws the list it is given. */
function Shown(props: {
  readonly pane: Pane
  readonly close: () => void
  readonly query: string
  readonly inUse: boolean
  readonly children: ReactNode
}) {
  const { pane, children, ...rest } = props
  const Draw = PANES[pane.kind] as FC<PaneProps<Pane['kind']>>
  return <Draw pane={pane} models={children} {...rest} />
}

/** What a page beside the one in use shows: its agent with nothing searched, chosen or lit. */
function useAsOpened(tab: string, face: ModelFace, favourites: readonly string[]) {
  return useMemo(
    () => ({
      rows: rowsFor(face.catalog, tab, '', favourites),
      providers: providersOf(face.catalog, tab),
      provider: null,
      query: '',
      row: -1,
    }),
    [tab, face.catalog, favourites],
  )
}

/** The way to one more provider, as the sheet's next page; none outside a sheet, or for an agent with
 *  one way to sign in. */
function useAddProvider(tab: string): (() => void) | undefined {
  const { harnesses } = useAgents()
  const stack = useSheetStack()
  const harness = harnesses.find((each) => each.id === tab)
  if (stack === null || harness === undefined || waysOf(harness).length < 2) return undefined
  return () =>
    stack.push({
      title: 'Add Provider',
      body: (
        <div className="lx-model-pane">
          <AgentMoreProviders harness={harness} done={stack.back} />
        </div>
      ),
    })
}

export function ModelPage(props: PageProps & { readonly tab: string }) {
  const { picker, face, favourites, close, fresh, idPrefix, tab } = props
  const inUse = tab === picker.tab
  const opened = useAsOpened(tab, face, favourites)
  const addProvider = useAddProvider(tab)
  const { focus } = picker
  const shown = inUse ? { ...picker, row: focus.zone === 'list' ? focus.row : -1 } : opened
  const searching = shown.query.trim() !== '' && tab !== ADD
  const pane = usePane(tab, shown.query, face)
  return (
    <Shown pane={pane} close={close} query={shown.query} inUse={inUse}>
      {searching ? null : <FreshNote tab={tab} face={face} fresh={fresh} />}
      <ModelProviders
        providers={searching ? [] : shown.providers}
        provider={shown.provider}
        select={picker.showProvider}
        add={addProvider}
      />
      <ModelList
        rows={shown.rows}
        active={shown.row}
        current={face.entry?.value ?? null}
        favourites={favourites}
        idPrefix={idPrefix}
        empty={emptyText(tab, shown.query, face)}
        setActive={picker.setRow}
        pick={picker.pick}
        star={picker.star}
        starts={(entry) => fresh?.tabs.has(entry.tab.id) === true && entry.tab.id !== tab}
      />
    </Shown>
  )
}
