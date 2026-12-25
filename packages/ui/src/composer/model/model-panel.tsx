/**
 * The model picker's panel, in the drawer from the bottom (the phone's sheet on a phone): the
 * search across its top, then the side of every agent on the machine
 * (`agent-tabs.ts`, `model-sidebar.tsx`) beside the tab's page (`model-page.tsx`; under a finger the
 * agents' pages are turned by a swipe, `model-pages.tsx`): its models
 * (`model-list.tsx`) under a row of its providers (`model-providers.tsx`), in a chat that keeps its
 * agent the other agents' too, each starting a new chat (`elsewhere.ts`), or what the agent needs first, signing in or
 * installing it, done here (`model-panes.tsx`); the last tab adds an agent. Under the models sit
 * the agent's options, one row of chips scrolled sideways (`agent-rows.tsx`: Mode, Effort,
 * switches, and Remote Access), which open their own pages (`option-page.tsx`,
 * `remote-page.tsx`): in place on a desk, the sheet's next page under a finger (`SheetStack`),
 * so the system's Back takes one step up. The search field takes
 * the focus on open and keeps it: typing searches every agent's models, the keys move through the
 * rail and the list (`use-model-picker.ts`), and Tab goes on from the rail to the options, where there are any. Escape or a click outside closes it (on a phone, a
 * swipe down); there is no Close button, the drawer's edge is enough.
 */
import type { OptionView, SessionId } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'

import { useAgents } from '../../agents-context.tsx'
import { SheetStack, useSheetStack } from '../../controls/sheet-stack.tsx'
import { installing } from '../../home/agent-install.tsx'
import { Codicon } from '../../icons/icon.tsx'
import { PhoneOpen } from '../../machines/phone-open.tsx'
import type { RemoteAccess } from '../../machines/remote-access.tsx'
import { REMOTE_WORDS, useRemoteAccess } from '../../machines/remote-access.tsx'
import { useCoarse } from '../../lib/screen.ts'
import { AgentChips, PageChip } from '../agent-rows.tsx'
import { OptionPage } from '../option-page.tsx'
import type { ModelFace } from '../picker-face.ts'
import { RemotePage, remoteValue } from '../remote-page.tsx'
import { rowId } from './model-list.tsx'
import { ModelPage } from './model-page.tsx'
import { ModelPages } from './model-pages.tsx'
import { ModelSidebar } from './model-sidebar.tsx'
import { withAgents } from './agent-tabs.ts'
import type { Fresh } from './elsewhere.ts'
import { withElsewhere } from './elsewhere.ts'
import { countsOf } from './model-rows.ts'
import { ADD } from './pane.ts'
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

interface BrowserProps {
  readonly picker: ModelPicker
  readonly face: ModelFace
  readonly favourites: readonly string[]
  readonly close: () => void
  readonly fresh: Fresh | null
}

/** The search across the top, the side and the tab's pane. */
function Browser({ picker, face, favourites, close, fresh }: BrowserProps) {
  const prefix = useId()
  const idOf = (tab: string) => `${prefix}-${tab}`
  const { field, focus, rows } = picker
  // The side shows the keys only while they are in the field, not once Tab took them under it.
  const [held, setHeld] = useState(true)
  useEffect(() => {
    // The panel arrives on the next frame; focusing earlier would be dropped.
    const frame = requestAnimationFrame(() => offerCaret(field.current))
    return () => cancelAnimationFrame(frame)
  }, [field])
  const active = rows.models.length > 0 ? rowId(idOf(picker.tab), focus.row) : undefined
  const counts = useMemo(() => countsOf(face.catalog), [face.catalog])
  const adding = picker.tab === ADD
  const searching = picker.query.trim() !== '' && !adding
  // Under a finger the agents are pages; what a search finds is every agent's, one list.
  const turns = useCoarse() && !searching
  const page = { picker, face, favourites, close, fresh }
  const strip = useRef<((pages: number, ms: number) => void) | null>(null)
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
            onFocus={() => setHeld(true)}
            onBlur={() => setHeld(false)}
          />
        </label>
      </div>
      <div className="lx-model-body">
        <ModelSidebar
          tabs={picker.tabs}
          harnesses={face.catalog.tabs}
          counts={counts}
          selected={searching ? -1 : focus.tab}
          focused={focus.zone === 'rail' && held}
          select={picker.showTab}
          pages={turns ? strip : undefined}
        />
        {turns ? (
          <ModelPages {...page} idOf={idOf} strip={strip} />
        ) : (
          <div className="lx-model-main">
            <ModelPage {...page} idPrefix={idOf(picker.tab)} tab={picker.tab} />
          </div>
        )}
      </div>
    </>
  )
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

/** The agent's options (Mode, Effort, toggles, Remote Access) in one row under the models. */
function OptionsFoot(props: {
  readonly session: SessionId
  readonly options: readonly OptionView[]
  readonly remote: RemoteAccess | null
  readonly openPage: (id: string) => void
}) {
  const { session, options, remote, openPage } = props
  if (options.length === 0 && remote === null) return null
  return (
    <div className="lx-model-options">
      <AgentChips
        session={session}
        options={options}
        open={openPage}
        tail={
          remote ? (
            <PageChip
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

/** Remote Access as it is now, on a page the sheet keeps open. */
function RemoteNow(props: {
  readonly back: () => void
  readonly done: () => void
  readonly openPhone: () => void
}) {
  const remote = useRemoteAccess()
  return remote ? <RemotePage remote={remote} {...props} /> : null
}

function Panel(props: ModelPanelProps & { readonly openPhone: () => void }) {
  const { session, options = [], favourites, close, openPhone } = props
  const { face, fresh } = useAgentsFace(props.face)
  const picker = useModelPicker({ session, face, favourites, close, fresh })
  const remote = useRemoteAccess()
  const stack = useSheetStack()
  const [page, setPage] = useState<string | null>(null)
  const toList = () => picker.setRow(picker.focus.row)
  /** What page `id` is called and holds; null where the agent has no such choice any more. */
  const pageOf = (id: string, back: () => void) => {
    if (id === REMOTE)
      return {
        title: REMOTE_WORDS.name,
        body: <RemoteNow back={back} done={close} openPhone={openPhone} />,
      }
    const option = options.find((each) => each.id === id)
    if (option === undefined || !('choices' in option)) return null
    return {
      title: option.name,
      body: <OptionPage session={session} option={option} back={back} />,
    }
  }
  const openPage = (id: string) => {
    const next = stack ? pageOf(id, stack.back) : null
    toList()
    if (stack && next) stack.push(next)
    else setPage(id)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    // Past the last option Tab may go round to the search: it comes to the list, as on open.
    if (event.key === 'Tab' && !event.shiftKey && event.target !== picker.field.current) toList()
    if (event.key !== 'Escape') return
    event.preventDefault()
    if (page !== null) setPage(null)
    else close()
  }
  // Under a finger the row stays through Add Agent too: gone and back, it would lay out and paint
  // every agent's page again as the person turns to it.
  const finger = useCoarse()
  const showOptions = picker.query.trim() === '' && (finger || picker.tab !== ADD)
  const subpage = page === null ? null : pageOf(page, () => setPage(null))
  return (
    <div
      className={subpage ? 'lx-model-panel lx-settings-panel' : 'lx-model-panel'}
      onKeyDown={onKeyDown}
    >
      {subpage?.body ?? (
        <>
          <Browser
            picker={picker}
            face={face}
            favourites={favourites}
            close={close}
            fresh={fresh}
          />
          {showOptions ? (
            <OptionsFoot session={session} options={options} remote={remote} openPage={openPage} />
          ) : null}
        </>
      )}
    </div>
  )
}

export function ModelPanel(props: ModelPanelProps) {
  const finger = useCoarse()
  const remote = useRemoteAccess()
  const [phone, setPhone] = useState(false)
  const panel = <Panel {...props} openPhone={() => setPhone(true)} />
  return (
    <>
      <div className="lx-model-dialog" role="dialog" aria-label="Model">
        {finger ? <SheetStack>{panel}</SheetStack> : panel}
      </div>
      {remote?.address ? (
        <PhoneOpen open={phone} close={() => setPhone(false)} address={remote.address} />
      ) : null}
    </>
  )
}
