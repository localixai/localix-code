/**
 * The window bar on a phone: one line under the screen's notch, on the page's own ground with no
 * edge of its own. On the chat: the drawer's button and, at the end, New Chat's pencil (none on a
 * new chat already shown) with, while the Event Center holds anything, its bell before it; no name
 * between them, since the person in a chat knows which it is and the drawer says where it runs.
 * An app's page (Settings) names itself there, after Back. Everything else the window bar spreads
 * over its buttons is in the drawer (Search, the terminals, the board, Settings), so the line has
 * no menu of its own. A document rises over it in a sheet that names it (`phone-sheet.tsx`). No
 * crumbs, no tabs: where the person is lives in the drawer, the branch and the changes in the
 * chips over the composer. While the person reads on down a chat the line steps out of the way and
 * leaves the screen to the words; a move back up, or the chat's top, brings it
 * (`use-line-away.ts`). An event that waits for the person keeps it, and so do a window's own
 * buttons, which lie beside it.
 */
import type { ReactNode, RefObject } from 'react'

import type { ListEntry } from '../controls/option-list.tsx'
import { Menu } from '../controls/menu.tsx'
import { DownloadsButton } from '../files/downloads-menu.tsx'
import { Icon } from '../icons/icon.tsx'
import { useTold } from '../lib/told.ts'
import type { GroundOthers } from '../home/ground-page.tsx'
import { useLineAway } from './use-line-away.ts'

/** One event of the bell's sheet: its full Event Center row and what brings it in front. */
interface LineEvent {
  readonly entry: ListEntry
  readonly run: () => void
}

/** An app's page that is the screen (Settings, a section of it): its name, Back, its own act. */
export interface LinePage {
  readonly title: string
  /** What holds it, or what is true of it now, under its name ('' for none). */
  readonly place: ReactNode
  /** What stands beside it (a chat's other subagents): its name opens them. */
  readonly others?: GroundOthers | undefined
  /** Back in the drawer's place puts it away. */
  readonly back: () => void
  /** The page's own act at the line's end (Machines' Add Machine), as a phone's top bar has. */
  readonly act?: { readonly label: string; readonly run: () => void } | undefined
}

export interface TitleLineProps {
  /** The page over the chat, or null on the chat itself, which the line does not name. */
  readonly page: LinePage | null
  /** The drawer's button: always there on the chat, so where the person is, Settings and the
   *  account are one press away even with no project open. */
  readonly drawer: { readonly open: boolean; readonly toggle: () => void }
  /** A new chat; null where one is already the screen, or there is no project to start it in. */
  readonly start: (() => void) | null
  /** The Event Center's events: the bell shows while there are any. */
  readonly events: readonly LineEvent[]
  /** Whether an event waits for the person: the bell shows a dot. */
  readonly alert: boolean
  /** The search's anchor: the palette opens over the line, at its first button. */
  readonly finder: RefObject<HTMLButtonElement | null>
}

/** The line's glyphs: 22px, the size a phone's own bars draw theirs at. */
const GLYPH = 22

function Named({ page }: { readonly page: LinePage }) {
  return (
    <>
      <span className="lx-line-name">
        <span>{page.title}</span>
        {page.others ? <Icon name="chevron-down" size={14} /> : null}
      </span>
      {page.place === '' ? null : <span className="lx-line-place">{page.place}</span>}
    </>
  )
}

/** The page's name as a button to the ones beside it, in the ui's one menu. */
function PageSwitch(props: { readonly page: LinePage; readonly others: GroundOthers }) {
  const { page, others } = props
  return (
    <Menu
      label={others.label}
      side="bottom"
      align="start"
      fixed
      className="lx-line-switch"
      entries={others.entries}
      pick={({ id }) => others.pick(id)}
      trigger={(trigger) => (
        <button
          type="button"
          className="lx-line-title"
          {...trigger}
          aria-label={`${page.title}, ${others.label}`}
        >
          <Named page={page} />
        </button>
      )}
    />
  )
}

function Lead(props: TitleLineProps) {
  const { drawer, page, finder } = props
  const anchor = (node: HTMLButtonElement | null) => {
    finder.current = node
  }
  return (
    <>
      {page ? (
        <button
          ref={anchor}
          type="button"
          className="lx-line-button"
          aria-label="Back"
          onClick={page.back}
        >
          <Icon name="back" size={GLYPH} />
        </button>
      ) : (
        <button
          ref={anchor}
          type="button"
          className="lx-line-button"
          aria-label={drawer.open ? 'Hide the sidebar' : 'Show the sidebar'}
          aria-expanded={drawer.open}
          onClick={drawer.toggle}
        >
          <Icon name="menu" size={GLYPH} />
        </button>
      )}
      {/* An app's page is named, since the line is all that says where the person is; a chat is
          not: the person in it knows which it is, and the drawer says where it runs. */}
      {page?.others ? (
        <PageSwitch page={page} others={page.others} />
      ) : (
        <div className="lx-line-title">{page ? <Named page={page} /> : null}</div>
      )}
    </>
  )
}

/** The bell: the Event Center's events in the ui's one menu, a bottom sheet under a finger. */
function Bell(props: { readonly events: readonly LineEvent[]; readonly alert: boolean }) {
  const { events } = props
  const entries: readonly ListEntry[] = events.length
    ? events.map(({ entry }, at) => ({ ...entry, id: String(at) }))
    : [{ id: 'none', label: 'No new events', disabled: true }]
  return (
    <Menu
      label="Events"
      side="bottom"
      align="end"
      fixed
      className="lx-event-center"
      // Keyed by place, not by words: two events may say the same.
      entries={entries}
      pick={({ id }) => events[Number(id)]?.run()}
      trigger={(trigger) => (
        <button
          type="button"
          className="lx-line-button"
          data-alert={props.alert || undefined}
          {...trigger}
          aria-label="Events"
        >
          <Icon name="bell" size={GLYPH} />
        </button>
      )}
    />
  )
}

export function TitleLine(props: TitleLineProps) {
  const { start, events } = props
  // A window's own buttons stand where the line does and never go: the chat's words would run
  // under them.
  const buttons = useTold('buttons')
  const leaves = props.page === null && !props.alert && !props.drawer.open && !buttons
  const { away, show } = useLineAway(leaves)
  return (
    <div
      className="lx-title-line"
      data-away={away ? '' : undefined}
      onFocus={(event) => (event.target.matches(':focus-visible') ? show() : undefined)}
    >
      <Lead {...props} />
      <DownloadsButton className="lx-line-button" iconSize={GLYPH} />
      {events.length > 0 ? <Bell events={events} alert={props.alert} /> : null}
      {start ? (
        <button type="button" className="lx-line-button" aria-label="New Session" onClick={start}>
          <Icon name="edit" size={GLYPH} />
        </button>
      ) : null}
      {props.page?.act ? (
        <button
          type="button"
          className="lx-line-button"
          aria-label={props.page.act.label}
          onClick={props.page.act.run}
        >
          <Icon name="plus" size={GLYPH} />
        </button>
      ) : null}
    </div>
  )
}
