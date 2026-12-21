/**
 * Commands in the window strip use the same palette, pages and sessions as the keys. On a phone
 * the strip is one line (`title-line.tsx`): New Chat and the events' bell; the rest of the strip's
 * commands are the drawer's (Search, the terminals, the board, Settings).
 */
import type { ReactNode } from 'react'
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { Menu } from '../controls/menu.tsx'
import type { HostPlaces } from '../slots.tsx'
import { PlacesProvider, useSlots } from '../slots.tsx'
import type { PageStore } from '../page/store.ts'
import type { Front, Terminals } from './front.ts'
import { keyWords, NEW_WORK_SESSION } from './keys.ts'
import { WindowBar } from './window.tsx'
import type { LinePage } from './title-line.tsx'
import { TitleLine } from './title-line.tsx'
import { popSide } from './side-stack.tsx'
import { usePageSwipe } from './use-page-swipe.ts'
import {
  PLACE_WORDS,
  putSectionOver,
  useSectionOver,
  useSectionPath,
  useSettingsAt,
} from '../home/settings-at.ts'
import type { ListEntry } from '../controls/option-list.tsx'
import {
  EventCenter,
  eventEntry,
  useEventLeads,
  useLeadTo,
  useWindowEvents,
} from './event-center.tsx'
import { DownloadsButton } from '../files/downloads-menu.tsx'
import type { EventLead, WindowEvent } from './events.ts'
import { bellSign } from './events.ts'
import type { useFind } from './workspace-acts.ts'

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
  readonly terminal: Terminals
  readonly places: HostPlaces
  readonly toggle: () => void
  readonly visible: boolean
  /** Laid out for a phone: one line instead of the strip, knowing whether the chat is a new one. */
  readonly phone: { readonly fresh: boolean } | null
  /** A project is open: with none, nothing of a project's is offered (a chat, a terminal). */
  readonly project: boolean
  /** The app's page on top of the work (Settings), by its title; null with none. */
  readonly layer: string | null
  /** Opens the lab's tip page outside the app (`Buy Us a Coffee`). */
  readonly support: () => void
}

/** Settings on a phone's top line: a page inside a section (a machine, its Log) by its name over
 *  the section's, Back one step up; a section's name with Back to the list; else Settings with
 *  Back to the work. The page under it then draws no Back and no way down of its own. */
function useSettingsLine(): LinePage {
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
  readonly phone: { readonly fresh: boolean }
  readonly start: () => void
  readonly rawEvents: readonly WindowEvent[]
  readonly lead: (lead: EventLead) => void
  readonly events: readonly { readonly entry: ListEntry; readonly run: () => void }[]
  readonly alert: boolean
}) {
  const { bar, phone, start } = props
  useEventLeads(props.rawEvents, props.lead)
  const settingsLine = useSettingsLine()
  const working = bar.layer === null
  // A swipe to the right across the page is its Back, as the ‹ is (`use-page-swipe.ts`).
  usePageSwipe(working ? null : settingsLine.back)
  return (
    <TitleLine
      page={working ? null : settingsLine}
      drawer={{ open: bar.visible, toggle: bar.toggle }}
      finder={bar.find.finder}
      alert={props.alert}
      start={working && bar.project && !phone.fresh ? start : null}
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
  const lead = useLeadTo(store, front, places)
  if (props.phone !== null) {
    return (
      <PhoneBar
        bar={props}
        phone={props.phone}
        start={start}
        rawEvents={events}
        lead={lead}
        alert={bellSign(events) === 'dot'}
        events={events.map((event) => ({ entry: eventEntry(event), run: () => lead(event.lead) }))}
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
          <DownloadsButton />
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
              { label: 'Buy Us a Coffee', run: props.support },
            ]}
          />
        </>
      }
    />
  )
}
