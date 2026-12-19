/**
 * The model picker's panel, in the drawer from the bottom (the phone's sheet on a phone): the
 * search across its top, then the side of every agent on the machine
 * (`agent-tabs.ts`, `model-sidebar.tsx`) beside the tab's pane (`pane.ts`): its models
 * (`model-list.tsx`) under a row of its providers (`model-providers.tsx`), in a chat that keeps its
 * agent the other agents' too, each starting a new chat (`elsewhere.ts`), or what the agent needs first, signing in or
 * installing it, done here (`model-panes.tsx`); the last tab adds an agent. Under the models sit
 * the agent's options (`agent-rows.tsx`: Mode, Effort, switches, and Remote Access) which drill
 * into their own subpages in place (`option-page.tsx`, `remote-page.tsx`). The search field takes
 * the focus on open and keeps it: typing searches every agent's models, the keys move through the
 * rail and the list (`use-model-picker.ts`). Escape or a click outside closes it (on a phone, a
 * swipe down); there is no Close button, the drawer's edge is enough.
 */
import type { OptionView, SessionId } from '@localix-code/contracts'
import type { FC, KeyboardEvent, ReactNode } from 'react'
import { useEffect, useId, useMemo, useState } from 'react'

import { useAgents } from '../../agents-context.tsx'
import { installing } from '../../home/agent-install.tsx'
import { Codicon } from '../../icons/icon.tsx'
import { PhoneOpen } from '../../machines/phone-open.tsx'
import type { RemoteAccess } from '../../machines/remote-access.tsx'
import { REMOTE_WORDS, useRemoteAccess } from '../../machines/remote-access.tsx'
import { AgentRows, PageRow } from '../agent-rows.tsx'
import { OptionPage } from '../option-page.tsx'
import type { ModelFace } from '../picker-face.ts'
import { RemotePage, remoteValue } from '../remote-page.tsx'
import { ModelList, rowId } from './model-list.tsx'
import { ModelProviders } from './model-providers.tsx'
import { ModelSidebar } from './model-sidebar.tsx'
import { withAgents } from './agent-tabs.ts'
import type { Fresh } from './elsewhere.ts'
import { withElsewhere } from './elsewhere.ts'
import { PANES } from './model-panes.tsx'
import type { PaneProps } from './model-panes.tsx'
import { countsOf, FAVOURITES } from './model-rows.ts'
import type { Pane } from './pane.ts'
import { ADD, paneOf } from './pane.ts'
import type { ModelPicker } from './use-model-picker.ts'
import { useModelPicker } from './use-model-picker.ts'
import { offerCaret } from '../../lib/caret.ts'

export interface ModelPanelProps {
  readonly session: SessionId
  readonly face: ModelFace
  readonly options?: readonly OptionView[]
  readonly favourites: readonly string[]
  readonly close: () => void
}

function emptyText(tab: string, query: string, face: ModelFace): string {
  if (query.trim() !== '') return 'No model matches'
  if (tab === FAVOURITES) return 'No favourites yet: star a model to keep it here'
  const harness = face.catalog.tabs.find((each) => each.id === tab)
  return harness?.hint ?? 'No models'
}

interface BrowserProps {
  readonly picker: ModelPicker
  readonly face: ModelFace
  readonly favourites: readonly string[]
  readonly close: () => void
  readonly fresh: Fresh | null
}

/** Over a tab whose models start a new chat, the one quiet line that says so. */
function FreshNote({ picker, face, fresh }: Pick<BrowserProps, 'picker' | 'face' | 'fresh'>) {
  if (!fresh?.tabs.has(picker.tab) || picker.query.trim() !== '') return null
  const name = face.catalog.tabs.find((tab) => tab.id === picker.tab)?.name ?? picker.tab
  return <p className="lx-model-fresh">A model of {name} starts a new chat</p>
}

/** The pane the tab shows, or the models while a search runs. */
function usePane(picker: ModelPicker, face: ModelFace): Pane {
  const { agents, harnesses } = useAgents()
  const models = face.catalog.entries.filter((entry) => entry.tab.id === picker.tab).length
  // A search shows the models it finds; on Add Agent the one field searches the registry.
  if (picker.query.trim() !== '' && picker.tab !== ADD) return { kind: 'models' }
  return paneOf({ tab: picker.tab, agents, harnesses, models })
}

/** The search across the top, the side and the tab's pane. */
function Browser({ picker, face, favourites, close, fresh }: BrowserProps) {
  const prefix = useId()
  const { field, focus, rows } = picker
  useEffect(() => {
    // The panel arrives on the next frame; focusing earlier would be dropped.
    const frame = requestAnimationFrame(() => offerCaret(field.current))
    return () => cancelAnimationFrame(frame)
  }, [field])
  const active = rows.models.length > 0 ? rowId(prefix, focus.row) : undefined
  const pane = usePane(picker, face)
  const counts = useMemo(() => countsOf(face.catalog), [face.catalog])
  const adding = picker.tab === ADD
  const searching = picker.query.trim() !== '' && !adding
  const words = adding ? 'Search the registry' : 'Search every agent’s models'
  return (
    <>
      <div className="lx-model-head">
        <label className="lx-model-search">
          <Codicon name="search" size={14} />
          <input
            ref={field}
            type="text"
            enterKeyHint="search"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-activedescendant={focus.zone === 'list' ? active : undefined}
            aria-label={adding ? words : 'Search models'}
            placeholder={words}
            spellCheck={false}
            value={picker.query}
            onChange={(event) => picker.setQuery(event.target.value)}
            onKeyDown={picker.onKeyDown}
          />
        </label>
      </div>
      <div className="lx-model-body">
        <ModelSidebar
          tabs={picker.tabs}
          harnesses={face.catalog.tabs}
          counts={counts}
          selected={searching ? -1 : focus.tab}
          focused={focus.zone === 'rail'}
          select={picker.showTab}
        />
        <div className="lx-model-main">
          <Shown pane={pane} close={close} query={picker.query}>
            <FreshNote picker={picker} face={face} fresh={fresh} />
            <ModelProviders
              providers={searching ? [] : picker.providers}
              provider={picker.provider}
              select={picker.showProvider}
            />
            <ModelList
              rows={rows}
              active={focus.zone === 'list' ? focus.row : -1}
              current={face.entry?.value ?? null}
              favourites={favourites}
              idPrefix={prefix}
              empty={emptyText(picker.tab, picker.query, face)}
              setActive={picker.setRow}
              pick={picker.pick}
              star={picker.star}
              starts={(entry) =>
                fresh?.tabs.has(entry.tab.id) === true && entry.tab.id !== picker.tab
              }
            />
          </Shown>
        </div>
      </div>
    </>
  )
}

/** The pane drawn by its kind; the models pane draws the list it is given. */
function Shown(props: {
  readonly pane: Pane
  readonly close: () => void
  readonly query: string
  readonly children: ReactNode
}) {
  const Draw = PANES[props.pane.kind] as FC<PaneProps<Pane['kind']>>
  return <Draw pane={props.pane} models={props.children} close={props.close} query={props.query} />
}

/**
 * The face with every agent of the machine on its rail, and, in a chat that keeps its agent, the
 * other agents' models (`elsewhere.ts`), which start a new chat.
 */
function useAgentsFace(face: ModelFace): {
  readonly face: ModelFace
  readonly fresh: Fresh | null
} {
  const { agents, harnesses, draftModel } = useAgents()
  return useMemo(() => {
    const all = withAgents(face.catalog, agents, harnesses, installing(agents, harnesses))
    const { catalog, fresh } = withElsewhere(all, draftModel, harnesses)
    return { face: { ...face, catalog }, fresh }
  }, [face, agents, harnesses, draftModel])
}

const REMOTE = 'remote'

/** Agent options (Mode, Effort, toggles, Remote Access) tucked cleanly under the model list. */
function OptionsFoot(props: {
  readonly session: SessionId
  readonly options: readonly OptionView[]
  readonly remote: RemoteAccess | null
  readonly openPage: (id: string) => void
}) {
  const { session, options, remote, openPage } = props
  if (options.length === 0 && remote === null) return null
  return (
    <div className="lx-model-options lx-settings-panel">
      <AgentRows
        session={session}
        options={options}
        open={openPage}
        tail={
          remote ? (
            <PageRow
              name={REMOTE_WORDS.name}
              value={remoteValue(remote)}
              open={() => openPage(REMOTE)}
            />
          ) : null
        }
      />
    </div>
  )
}

export function ModelPanel(props: ModelPanelProps) {
  const { session, options = [], favourites, close } = props
  const { face, fresh } = useAgentsFace(props.face)
  const picker = useModelPicker({ session, face, favourites, close, fresh })
  const remote = useRemoteAccess()
  const [page, setPage] = useState<string | null>(null)
  const [phone, setPhone] = useState(false)
  const shown = options.find((option) => option.id === page)
  const back = () => setPage(null)
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    if (page !== null) back()
    else close()
  }
  const showOptions = page === null && picker.query.trim() === '' && picker.tab !== ADD
  const subpage =
    page === REMOTE && remote ? (
      <RemotePage remote={remote} back={back} done={close} openPhone={() => setPhone(true)} />
    ) : shown && 'choices' in shown ? (
      <OptionPage session={session} option={shown} back={back} />
    ) : null
  return (
    <>
      <div
        className={subpage ? 'lx-model-panel lx-settings-panel' : 'lx-model-panel'}
        role="dialog"
        aria-label="Model"
        onKeyDown={onKeyDown}
      >
        {subpage ?? (
          <>
            <Browser
              picker={picker}
              face={face}
              favourites={favourites}
              close={close}
              fresh={fresh}
            />
            {showOptions ? (
              <OptionsFoot session={session} options={options} remote={remote} openPage={setPage} />
            ) : null}
          </>
        )}
      </div>
      {remote?.address ? (
        <PhoneOpen open={phone} close={() => setPhone(false)} address={remote.address} />
      ) : null}
    </>
  )
}
