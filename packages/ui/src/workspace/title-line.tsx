/**
 * The window bar on a phone: one line under the screen's notch, on the page's own ground with no
 * edge of its own. On the chat: the drawer's button, the chat's name over "project · machine",
 * and at the end New Chat's pencil (none on a new chat already shown) with, while the Event
 * Center holds anything, its bell before it. Everything else the window bar spreads over its
 * buttons is in the drawer (Search, the terminals, the board, Settings), so the line has no menu
 * of its own. A document rises over it in a sheet that names it (`phone-sheet.tsx`). No crumbs,
 * no tabs: where the person is lives in the drawer, the branch and the changes in the chips over
 * the composer.
 */
import type { ReactNode, RefObject } from 'react'

import { Menu } from '../controls/menu.tsx'
import { Icon } from '../icons/icon.tsx'

/** One event of the bell's sheet. */
interface LineEvent {
  readonly label: string
  readonly run: () => void
}

export interface TitleLineProps {
  /** The session's name, optional leading mark (agent icon once started), and "project · computer". */
  readonly title: string
  readonly place: string
  readonly lead?: ReactNode | undefined
  /** The drawer's button: always there, so where the person is, Settings and the account are
   *  one press away even with no project open. */
  readonly drawer: { readonly open: boolean; readonly toggle: () => void }
  /** A new chat; null where one is already the screen, or there is no project to start it in. */
  readonly start: (() => void) | null
  /** The Event Center's events: the bell shows while there are any. */
  readonly events: readonly LineEvent[]
  /** Whether an event waits for the person: the bell shows a dot. */
  readonly alert: boolean
  /** The search's anchor: the palette opens over the line, at its first button. */
  readonly finder: RefObject<HTMLButtonElement | null>
  /** An app's page (Settings) is the screen: Back in the drawer's place puts it away. */
  readonly back?: () => void
  /** Opens the project and computer switcher directly from the chat top line. */
  readonly openPlaces?: (() => void) | undefined
  /** The page's own act at the line's end (Machines' Add Machine), as a phone's top bar has. */
  readonly act?: { readonly label: string; readonly run: () => void } | undefined
}

/** The line's glyphs: 22px, the size a phone's own bars draw theirs at. */
const GLYPH = 22

function Lead(props: TitleLineProps) {
  const { drawer, back, finder } = props
  const anchor = (node: HTMLButtonElement | null) => {
    finder.current = node
  }
  const titleName = (
    <span className="lx-line-name">
      {props.lead ? (
        <>
          {props.lead}
          <span>{props.title}</span>
        </>
      ) : (
        props.title
      )}
    </span>
  )
  return (
    <>
      {back ? (
        <button
          ref={anchor}
          type="button"
          className="lx-line-button"
          aria-label="Back"
          onClick={back}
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
      {props.openPlaces ? (
        <button
          type="button"
          className="lx-line-title"
          aria-label={
            props.place === ''
              ? `${props.title}. Switch project or computer`
              : `${props.title}, ${props.place}. Switch project or computer`
          }
          onClick={props.openPlaces}
        >
          {titleName}
          {props.place === '' ? null : (
            <span className="lx-line-place">
              <span className="lx-line-place-text">{props.place}</span>
              <Icon name="chevron-down" size={12} className="lx-line-place-chevron" />
            </span>
          )}
        </button>
      ) : (
        <div className="lx-line-title">
          {titleName}
          {props.place === '' ? null : <span className="lx-line-place">{props.place}</span>}
        </div>
      )}
    </>
  )
}

/** The bell: the Event Center's events in the ui's one menu, a bottom sheet under a finger. */
function Bell(props: { readonly events: readonly LineEvent[]; readonly alert: boolean }) {
  const { events } = props
  return (
    <Menu
      label="Events"
      side="bottom"
      align="end"
      fixed
      // Keyed by place, not by words: two events may say the same.
      entries={events.map(({ label }, at) => ({ id: String(at), label }))}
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
  return (
    <div className="lx-title-line">
      <Lead {...props} />
      {events.length > 0 ? <Bell events={events} alert={props.alert} /> : null}
      {start ? (
        <button type="button" className="lx-line-button" aria-label="New Session" onClick={start}>
          <Icon name="edit" size={GLYPH} />
        </button>
      ) : null}
      {props.act ? (
        <button
          type="button"
          className="lx-line-button"
          aria-label={props.act.label}
          onClick={props.act.run}
        >
          <Icon name="plus" size={GLYPH} />
        </button>
      ) : null}
    </div>
  )
}
