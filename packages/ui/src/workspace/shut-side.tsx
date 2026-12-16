/**
 * The side shut, as the app's: a narrow rail where it was. Its button opens it again; then a tile
 * for the chat and for each open tab, the one in front lit, its name as the pointer rests on it;
 * the account's picture at the foot. Nothing else moves: the panes keep their place beside it.
 * Its edge is the side's: pulled, the side comes out and follows the pointer.
 */
import type { LocalixAccountView } from '@localix-code/contracts'

import { Icon } from '../icons/icon.tsx'
import { AccountButton } from '../home/account-foot.tsx'
import { labelOf, TabGlyph } from './doc-tab.tsx'
import { docKey, type WorkDocs } from './docs.ts'
import type { Front } from './front.ts'

const NO_PROGRAMS: ReadonlyMap<string, string> = new Map()

export function ShutSide(props: {
  readonly open: () => void
  readonly docs: WorkDocs
  readonly front: Front
  readonly chatTitle: string
  /** A project is open: only then does the window hold a chat to show. */
  readonly project: boolean
  /** Pulls the side out by the rail's edge: the pointer's place across and the rail's width. */
  readonly pull: (at: number, from: number) => void
  /** The account's picture at the foot, unless the host shows it in a place of its own. */
  readonly account: LocalixAccountView | null
}) {
  const { docs, front } = props
  return (
    <nav className="lx-shut-side" aria-label="Sidebar">
      <button
        type="button"
        className="lx-shut-tile"
        aria-label="Show the sidebar"
        title="Show the sidebar"
        onClick={props.open}
      >
        <Icon name="sidebar" size={16} />
      </button>
      <div className="lx-shut-tabs">
        {props.project && front.chatOpen ? (
          <button
            type="button"
            className="lx-shut-tile"
            data-on={front.chatFront || undefined}
            aria-label={props.chatTitle}
            title={props.chatTitle}
            onClick={front.showChat}
          >
            <Icon name="chat" size={16} />
          </button>
        ) : null}
        {docs.docs.map((doc) => {
          const key = docKey(doc)
          const label = labelOf(doc, NO_PROGRAMS)
          return (
            <button
              key={key}
              type="button"
              className="lx-shut-tile"
              data-on={(!front.chatFront && docs.front === key) || undefined}
              aria-label={label}
              title={label}
              onClick={() => front.show(key)}
            >
              <TabGlyph doc={doc} />
            </button>
          )
        })}
      </div>
      {props.account === null ? null : <AccountButton account={props.account} place="rail" />}
      {/* The rail's edge, where the side's was: pulled, the side comes out (its button is the
          way in for the keyboard and assistive tools). */}
      <div
        aria-hidden="true"
        className="lx-splitter right-0"
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.preventDefault()
          const rail = event.currentTarget.parentElement
          props.pull(event.clientX, rail?.offsetWidth ?? 0)
        }}
      />
    </nav>
  )
}
