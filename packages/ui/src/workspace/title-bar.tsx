/**
 * Commands in the window strip use the same palette, pages and sessions as the keys. On a phone
 * the strip is one line (`title-line.tsx`): New Chat and the events' bell; the rest of the strip's
 * commands are the drawer's (Search, the terminals, the board, Settings).
 */
import type { ReactNode } from 'react'
import { useState } from 'react'
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { useDevicesPort } from '../device/devices-port.ts'
import type { MenuAsk } from '../controls/menu.tsx'
import { Menu } from '../controls/menu.tsx'
import type { ListEntry } from '../controls/option-list.tsx'
import type { HostPlaces } from '../slots.tsx'
import { PlacesProvider, useSlots } from '../slots.tsx'
import type { PageStore } from '../page/store.ts'
import type { Front, Terminals, Work } from './front.ts'
import { startSession } from './front.ts'
import { useHistoryList } from './history-list.tsx'
import { keyWords, NEW_DEVICE, NEW_WORK_SESSION, withKeys } from './keys.ts'
import { WindowBar } from './window.tsx'
import type { LinePage } from './title-line.tsx'
import { useGroundLine } from '../home/ground-page.tsx'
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
}

/** A list a menu's button shows in place of its commands, while it was asked for (`ask`). */
interface Asked {
  readonly ask: MenuAsk | null
  readonly label: string
  readonly entries: readonly ListEntry[]
  readonly pick: (entry: ListEntry) => void
}

function Actions(props: {
  readonly icon: IconName
  readonly name: string
  readonly entries: readonly Command[]
  readonly asked?: Asked
}) {
  // The list asked for stays the menu's until its button is pressed, which is for its commands.
  const [listed, setListed] = useState(false)
  if (props.asked?.ask && !listed) setListed(true)
  const list = listed && props.asked ? props.asked : null
  return (
    <Menu
      label={list?.label ?? props.name}
      side="bottom"
      align="end"
      fixed
      entries={list?.entries ?? props.entries.map(({ label }) => ({ id: label, label }))}
      pick={(entry) =>
        list ? list.pick(entry) : props.entries.find(({ label }) => label === entry.id)?.run()
      }
      openAsk={props.asked?.ask}
      trigger={(trigger) => (
        <button
          type="button"
          className="lx-window-action"
          {...trigger}
          onClick={() => {
            setListed(false)
            trigger.onClick()
          }}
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
      title={withKeys('Search', 'search')}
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
  /** The session's documents, for Tab History. */
  readonly work: Work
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
  readonly start: () => void
  readonly events: readonly WindowEvent[]
  readonly lead: (lead: EventLead) => void
}) {
  const { bar, start, events, lead } = props
  useEventLeads(events, lead)
  const settingsLine = useSettingsLine()
  const working = bar.layer === null
  // A page gone into on the chat's own ground: its Back, and its name where it does not say it itself.
  const ground = useGroundLine()
  const groundLine = ground === null ? null : { title: '', place: '', ...ground }
  const line = working ? groundLine : settingsLine
  // A swipe to the right across the page is its Back, as the ‹ is (`use-page-swipe.ts`).
  usePageSwipe(line?.back ?? null)
  return (
    <TitleLine
      page={line}
      drawer={{ open: bar.visible, toggle: bar.toggle }}
      finder={bar.find.finder}
      alert={bellSign(events) === 'dot'}
      start={line === null && bar.project && bar.phone?.fresh !== true ? start : null}
      events={events.map((event) => ({ entry: eventEntry(event), run: () => lead(event.lead) }))}
    />
  )
}

export function TitleBar(props: TitleBarProps) {
  const { store, find, front, terminal, places } = props
  const start = () => startSession(store, front)
  const events = useWindowEvents(store)
  const lead = useLeadTo(store, front, places)
  const devices = useDevicesPort()
  const device = () => front.open({ kind: 'device', id: null })
  const history = useHistoryList(store, props.work, front)
  if (props.phone !== null)
    return <PhoneBar bar={props} start={start} events={events} lead={lead} />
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
              ...(devices === null ? [] : [{ label: NEW_DEVICE, run: device }]),
            ]}
          />
          <DownloadsButton />
          <EventCenter events={events} lead={lead} openAsk={find.eventsAsk} />
          <Actions
            name="More Window Actions"
            icon="dots"
            asked={{ ask: find.historyAsk, ...history }}
            entries={[
              { label: props.visible ? 'Hide Sidebar' : 'Show Sidebar', run: props.toggle },
              { label: 'Show Chat', run: front.showChat },
              { label: 'Session History', run: find.chats },
              { label: 'Tab History', run: find.history },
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
