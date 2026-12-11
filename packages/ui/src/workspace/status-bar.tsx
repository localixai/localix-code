/**
 * The workspace's foot: the branch and its changes on the left (a press opens the Git view); on
 * the right the session's terminal (a press shows it, or opens one in the project) and the Localix
 * Account (its menu, or Sign In), the one place the web keeps it.
 */
import type { LocalixAccountView } from '@localix-code/contracts'

import { AccountButton } from '../home/account-foot.tsx'
import { Icon } from '../icons/icon.tsx'
import { cn } from '../kit/cn.ts'
import { FOCUS, ROW } from '../kit/classes.ts'
import type { GitStatusView } from './readers.ts'

const QUIET = cn(
  ROW.base,
  ROW.hover,
  FOCUS,
  'flex h-6 items-center gap-1.5 px-1.5 text-xs text-muted-foreground hover:text-foreground',
)

const changesText = (count: number): string => (count === 1 ? '1 change' : `${count} changes`)

export function StatusBar(props: {
  readonly git: GitStatusView
  readonly showGit: () => void
  readonly terminal: () => void
  readonly account: LocalixAccountView
}) {
  const { git, showGit, terminal } = props
  const changes = git.files.length
  return (
    <footer className="flex h-8 shrink-0 items-center gap-1 border-t border-border px-2 text-xs">
      {git.repository ? (
        <button type="button" onClick={showGit} className={QUIET}>
          <Icon name="branch" size={14} />
          <span>{git.branch ?? 'detached'}</span>
          {changes > 0 ? <span>· {changesText(changes)}</span> : null}
        </button>
      ) : null}
      <div className="flex-1" />
      <button type="button" onClick={terminal} className={QUIET}>
        <Icon name="terminal" size={14} />
        <span>Terminal</span>
      </button>
      <AccountButton account={props.account} />
    </footer>
  )
}
