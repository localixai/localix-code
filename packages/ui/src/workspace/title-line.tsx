/**
 * The window bar on a phone: one line, 48px under the screen's notch. On the chat: the drawer's
 * button, the chat's name over "project · machine", and ⋯ with what the window bar spreads over
 * its buttons (a new work session, the terminal, search, Settings, the events). A document rises
 * over it in a sheet that names it (`phone-sheet.tsx`). No crumbs, no tabs: where the person is
 * lives in the drawer, and the branch and the changes in the chips over the composer.
 */
import type { RefObject } from 'react'

import { Menu } from '../controls/menu.tsx'
import { Icon } from '../icons/icon.tsx'

/** One row of the ⋯ menu. */
interface LineCommand {
  readonly label: string
  readonly run: () => void
  readonly disabled?: boolean
}

export interface TitleLineProps {
  /** The chat's name, and where it is: "project · machine". */
  readonly title: string
  readonly place: string
  /** The drawer's button: always there, so where the person is, Settings and the account are
   *  one press away even with no project open. */
  readonly drawer: { readonly open: boolean; readonly toggle: () => void }
  readonly commands: readonly LineCommand[]
  /** Whether an event waits for the person: ⋯ shows a dot. */
  readonly alert: boolean
  /** The search's anchor: the palette opens over the line, at ⋯. */
  readonly finder: RefObject<HTMLButtonElement | null>
  /** An app's page (Settings) is the screen: Back in the drawer's place puts it away. */
  readonly back?: () => void
}

function Lead(props: TitleLineProps) {
  const { drawer, back } = props
  return (
    <>
      {back ? (
        <button type="button" className="lx-line-button" aria-label="Back" onClick={back}>
          <Icon name="back" size={20} />
        </button>
      ) : (
        <button
          type="button"
          className="lx-line-button"
          aria-label={drawer.open ? 'Hide the sidebar' : 'Show the sidebar'}
          aria-expanded={drawer.open}
          onClick={drawer.toggle}
        >
          <Icon name="menu" size={20} />
        </button>
      )}
      <div className="lx-line-title">
        <span className="lx-line-name">{props.title}</span>
        {props.place === '' ? null : <span className="lx-line-place">{props.place}</span>}
      </div>
    </>
  )
}

export function TitleLine(props: TitleLineProps) {
  const { commands } = props
  return (
    <div className="lx-title-line">
      <Lead {...props} />
      <Menu
        label="More"
        side="bottom"
        align="end"
        fixed
        entries={commands.map(({ label, disabled }) => ({
          id: label,
          label,
          disabled: !!disabled,
        }))}
        pick={({ id }) => commands.find((command) => command.label === id)?.run()}
        trigger={(trigger) => (
          <button
            type="button"
            className="lx-line-button"
            data-alert={props.alert || undefined}
            {...trigger}
            ref={(node) => {
              trigger.ref(node)
              props.finder.current = node
            }}
            aria-label="More"
          >
            <Icon name="dots" size={18} />
          </button>
        )}
      />
    </div>
  )
}
