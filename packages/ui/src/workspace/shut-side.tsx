/**
 * The side shut: a calm, narrow icon rail where the sidebar was. Its top tile opens the sidebar
 * again; its middle tiles jump straight to the project's sections (`Sessions`, `Files`, `Git`)
 * and to `Terminal` when a project is open; its foot holds `Settings` right above the account's
 * picture. Its right edge is the side's own: pulled, the sidebar comes out and follows the
 * pointer.
 */
import type { LocalixAccountView } from '@localix-code/contracts'

import { AccountButton } from '../home/account-foot.tsx'
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import type { WorkspaceKeyId } from './key-table.ts'
import { keyWords } from './keys.ts'
import type { SideLayer } from './side-stack.tsx'
import { shownView, type SideView } from './side.tsx'

const VIEW_JUMP: {
  readonly [V in SideView]: { readonly icon: IconName; readonly label: string }
} = {
  sessions: { icon: 'chat', label: 'Sessions' },
  files: { icon: 'folder', label: 'Files' },
  git: { icon: 'branch', label: 'Git' },
}

const titleOf = (label: string, id: WorkspaceKeyId): string => {
  const shortcut = keyWords(id)
  return shortcut === '' ? label : `${label} (${shortcut})`
}

interface ShutSideProps {
  readonly open: () => void
  /** The views the project offers (`sideViews`), in order. */
  readonly offered: readonly SideView[]
  /** The sidebar view currently selected. */
  readonly view: SideView
  /** Opens the sidebar directly to `view`. */
  readonly showSide: (view: SideView) => void
  /** Shows or opens the project's terminal; null with no project open. */
  readonly terminal: (() => void) | null
  readonly settings: () => void
  /** The layer currently over the side (`'settings'`), or null for the project's views. */
  readonly layer: SideLayer | null
  /** Pulls the side out by the rail's edge: the pointer's place across and the rail's width. */
  readonly pull: (at: number, from: number) => void
  /** The account's picture at the foot, unless the host shows it in a place of its own. */
  readonly account: LocalixAccountView | null
}

export function ShutSide(props: ShutSideProps) {
  const active = shownView(props.view, props.offered)
  return (
    <nav className="lx-shut-side" aria-label="Sidebar">
      <button
        type="button"
        className="lx-shut-tile"
        aria-label="Show the sidebar"
        title={titleOf('Show the sidebar', 'sidebar')}
        onClick={props.open}
      >
        <Icon name="sidebar" size={16} />
      </button>
      <span className="lx-shut-rule" aria-hidden="true" />
      <div className="lx-shut-nav">
        {props.offered.map((view) => {
          const jump = VIEW_JUMP[view]
          return (
            <button
              key={view}
              type="button"
              className="lx-shut-tile"
              data-on={props.layer === null && active === view ? '' : undefined}
              aria-label={jump.label}
              title={jump.label}
              onClick={() => props.showSide(view)}
            >
              <Icon name={jump.icon} size={16} />
            </button>
          )
        })}
        {props.terminal === null ? null : (
          <button
            type="button"
            className="lx-shut-tile"
            aria-label="Show Terminal"
            title={titleOf('Show Terminal', 'show-terminal')}
            onClick={props.terminal}
          >
            <Icon name="terminal" size={16} />
          </button>
        )}
      </div>
      <div className="lx-shut-foot">
        <button
          type="button"
          className="lx-shut-tile"
          data-on={props.layer === 'settings' ? '' : undefined}
          aria-label="Settings"
          title={titleOf('Settings', 'settings')}
          onClick={props.settings}
        >
          <Icon name="gear" size={16} />
        </button>
        {props.account === null ? null : <AccountButton account={props.account} place="rail" />}
      </div>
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
