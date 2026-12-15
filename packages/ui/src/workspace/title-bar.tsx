/**
 * Commands in the window strip use the same palette, pages and sessions as the keys. On a phone
 * the strip is one line (`title-line.tsx`) and its buttons' commands are in its ⋯.
 */
import type { ReactNode } from 'react'
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { Menu } from '../controls/menu.tsx'
import type { HostPlaces } from '../slots.tsx'
import { PlacesProvider } from '../slots.tsx'
import type { PageStore } from '../page/store.ts'
import type { Front, Terminals, Work } from './front.ts'
import { keyWords, NEW_WORK_SESSION } from './keys.ts'
import { WindowBar } from './window.tsx'
import { TitleLine } from './title-line.tsx'
import { popSide } from './side-stack.tsx'
import { PLACE_WORDS, putSectionOver, useSectionOver, useSettingsAt } from '../home/settings-at.ts'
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

/** What the bar shows on a phone: the chat's name and its place. */
interface PhoneTitle {
  readonly title: string
  readonly place: string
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
  readonly visible: boolean
  /** Laid out for a phone: one line instead of the strip. */
  readonly phone: PhoneTitle | null
  /** A project is open: with none, nothing of a project's is offered (a chat, a terminal). */
  readonly project: boolean
  /** The app's page on top of the work (Settings), by its title; null with none. */
  readonly layer: string | null
}

/** Settings on a phone's top line: a section's name with Back to the list over it, else Settings
 *  with Back to the work; the page under it then draws no Back of its own. */
function useSettingsLine() {
  const over = useSectionOver()
  const { place } = useSettingsAt()
  return over
    ? { title: PLACE_WORDS[place].label, place: '', back: () => putSectionOver(false) }
    : { title: 'Settings', place: '', back: popSide }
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
  const settingsLine = useSettingsLine()
  if (props.phone !== null)
    return (
      <TitleLine
        {...(props.layer === null ? props.phone : settingsLine)}
        drawer={{ open: props.visible, toggle: props.toggle }}
        finder={find.finder}
        alert={bellSign(events) === 'dot'}
        commands={[
          ...(props.project
            ? [
                { label: NEW_WORK_SESSION, run: start },
                { label: 'Terminal', run: terminal.show },
              ]
            : []),
          { label: 'Search', run: () => find.set('All') },
          // A board is a project's: with none open it would be an empty sheet.
          ...(props.project ? [{ label: 'Board', run: () => front.open({ kind: 'board' }) }] : []),
          { label: 'Machines', run: () => places.page('machines') },
          { label: 'Settings', run: () => places.page('settings') },
          ...events.map((event) => ({ label: event.title, run: () => lead(event.lead) })),
        ]}
      />
    )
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
              { label: 'Chat History', run: find.chats },
              { label: 'Settings', run: () => places.page('settings') },
              { label: 'Machines', run: () => places.page('machines') },
              { label: 'Agents', run: () => places.page('agents') },
              { label: 'Plan Usage', run: () => places.page('usage') },
            ]}
          />
        </>
      }
    />
  )
}
