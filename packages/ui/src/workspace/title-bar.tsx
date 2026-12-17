/**
 * Commands in the window strip use the same palette, pages and sessions as the keys. On a phone
 * the strip is one line (`title-line.tsx`): New Chat and the events' bell; the rest of the strip's
 * commands are the drawer's (Search, the terminals, the board, Settings).
 */
import type { ReactNode } from 'react'
import { HarnessIcon } from '../controls/harness-icon.tsx'
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { Menu } from '../controls/menu.tsx'
import type { HostPlaces } from '../slots.tsx'
import { PlacesProvider, useSlots } from '../slots.tsx'
import type { PageStore } from '../page/store.ts'
import type { Front, Terminals, Work } from './front.ts'
import { keyWords, NEW_WORK_SESSION } from './keys.ts'
import type { PhoneTitle } from './phone-work.ts'
import { WindowBar } from './window.tsx'
import { TitleLine } from './title-line.tsx'
import { putPlacesOver } from './places-over.ts'
import { popSide } from './side-stack.tsx'
import {
  PLACE_WORDS,
  putSectionOver,
  useSectionOver,
  useSectionPath,
  useSettingsAt,
} from '../home/settings-at.ts'
import { EventCenter, useLeadTo, useWindowEvents } from './event-center.tsx'
import { HistoryMenu } from './history-menu.tsx'
import { reopenedOf } from './tab-history.ts'
import { usePageSnapshot } from './snapshot.ts'
import { bellSign } from './events.ts'
import type { useFind } from './workspace-acts.ts'
import { useTabNames } from './tab-names.ts'

interface Command {
  readonly label: string
  readonly run: () => void
  readonly disabled?: boolean
}
function Actions(props: {
  readonly icon: IconName
  readonly name: string
  readonly entries: readonly Command[]
}) {
  return (
    <Menu
      label={props.name}
      side="bottom"
      align="end"
      fixed
      entries={props.entries.map(({ label, disabled }) => ({
        id: label,
        label,
        disabled: !!disabled,
      }))}
      pick={({ id }) => props.entries.find((entry) => entry.label === id)?.run()}
      trigger={(trigger) => (
        <button
          type="button"
          className="lx-window-action"
          {...trigger}
          title={props.name}
          aria-label={props.name}
        >
          <Icon name={props.icon} size={16} />
        </button>
      )}
    />
  )
}

/** The bar's search field at rest: pressed, the palette opens over it and takes the typing. */
function SearchField({ find }: { readonly find: ReturnType<typeof useFind> }) {
  const shortcut = keyWords('search')
  return (
    <button
      type="button"
      className="lx-window-search"
      ref={find.finder}
      aria-label="Search"
      aria-haspopup="listbox"
      aria-expanded={find.open}
      title={shortcut === '' ? 'Search' : `Search (${shortcut})`}
      onClick={() => find.set(find.open ? null : 'All')}
    >
      <Icon name="search" />
      <span>Search</span>
      {shortcut === '' ? null : <kbd>{shortcut}</kbd>}
    </button>
  )
}

interface TitleBarProps {
  readonly lead: ReactNode
  readonly store: PageStore
  readonly find: ReturnType<typeof useFind>
  readonly front: Front
  /** The session's documents, for its History. */
  readonly work: Work
  readonly terminal: Terminals
  readonly places: HostPlaces
  readonly toggle: () => void
  readonly openDrawer?: () => void
  readonly visible: boolean
  /** Laid out for a phone: one line instead of the strip. */
  readonly phone: PhoneTitle | null
  /** A project is open: with none, nothing of a project's is offered (a chat, a terminal). */
  readonly project: boolean
  /** The app's page on top of the work (Settings), by its title; null with none. */
  readonly layer: string | null
}

/** Settings on a phone's top line: a page inside a section (a machine, its Log) by its name over
 *  the section's, Back one step up; a section's name with Back to the list; else Settings with
 *  Back to the work. The page under it then draws no Back and no way down of its own. */
function useSettingsLine() {
  const over = useSectionOver()
  const { place } = useSettingsAt()
  const deep = useSectionPath().at(-1)
  const add = useSlots().machines?.add
  if (over && deep !== undefined)
    return { title: deep.title, place: PLACE_WORDS[place].label, back: deep.back }
  // Computers adds one from its top line's +, as a phone's list of devices does.
  const act = place === 'computers' && add ? { label: 'Add Computer', run: add } : undefined
  return over
    ? { title: PLACE_WORDS[place].label, place: '', back: () => putSectionOver(false), act }
    : { title: 'Settings', place: '', back: popSide }
}

function PhoneBar(props: {
  readonly bar: TitleBarProps
  readonly phone: PhoneTitle
  readonly start: () => void
  readonly events: readonly { readonly label: string; readonly run: () => void }[]
  readonly alert: boolean
}) {
  const { bar, phone, start } = props
  const { fresh, harness, ...title } = phone
  const settingsLine = useSettingsLine()
  const working = bar.layer === null
  const phoneLead =
    working && harness !== null ? (
      <HarnessIcon svg={harness.icon} name={harness.name} size={14} />
    ) : null
  const openPlaces =
    working && title.place !== '' && bar.openDrawer
      ? () => {
          bar.openDrawer?.()
          putPlacesOver(true)
        }
      : undefined
  return (
    <TitleLine
      {...(working ? title : settingsLine)}
      lead={phoneLead}
      openPlaces={openPlaces}
      drawer={{ open: bar.visible, toggle: bar.toggle }}
      finder={bar.find.finder}
      alert={props.alert}
      start={working && bar.project && !fresh ? start : null}
      events={props.events}
    />
  )
}

export function TitleBar(props: TitleBarProps) {
  const { store, find, front, terminal, places } = props
  const start = () => {
    store.host.navigate({ kind: 'home' })
    front.showChat()
    store.receive({ type: 'focus' })
  }
  const events = useWindowEvents(store)
  const { view } = usePageSnapshot(store)
  const names = useTabNames(view.terminals.list)
  const lead = useLeadTo(store, front, places)
  if (props.phone !== null) {
    return (
      <PhoneBar
        bar={props}
        phone={props.phone}
        start={start}
        alert={bellSign(events) === 'dot'}
        events={events.map((event) => ({ label: event.title, run: () => lead(event.lead) }))}
      />
    )
  }
  return (
    <WindowBar
      lead={<PlacesProvider value={places}>{props.lead}</PlacesProvider>}
      search={<SearchField find={find} />}
      actions={
        <>
          <Actions
            name="Create"
            icon="plus"
            entries={[
              { label: NEW_WORK_SESSION, run: start },
              { label: 'New Terminal', run: terminal.add },
            ]}
          />
          <HistoryMenu
            docs={props.work.docs}
            programs={names}
            show={front.show}
            again={(key) => {
              props.work.change((now) => reopenedOf(now, key))
              front.toDoc()
            }}
            openAsk={find.historyAsk}
          />
          <EventCenter events={events} lead={lead} openAsk={find.eventsAsk} />
          <Actions
            name="More Window Actions"
            icon="dots"
            entries={[
              { label: props.visible ? 'Hide Sidebar' : 'Show Sidebar', run: props.toggle },
              { label: 'Show Chat', run: front.showChat },
              { label: 'Session History', run: find.chats },
              { label: 'Settings', run: () => places.page('settings') },
              { label: 'Computers', run: () => places.page('machines') },
              { label: 'Agents', run: () => places.page('agents') },
              { label: 'Plan Usage', run: () => places.page('usage') },
            ]}
          />
        </>
      }
    />
  )
}
