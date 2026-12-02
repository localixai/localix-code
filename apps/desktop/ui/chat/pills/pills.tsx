//! The pills over the composer, the app's own widget in the shared chat's slot: the project's
//! branch, and its uncommitted changes with the lines added and taken away. Each is a quiet
//! button of the token radius (`.pill`); the row is not there where the folder is no repository.
//! The branch opens the window's menu of branches; the changes show the side's Git view.
import { memo } from 'react'
import { branchMenu, pillsOf, type Git, type MenuItem } from './git-pills'

interface PillsProps {
  readonly git: Git | null
  /** How many files changed. */
  readonly count: number
  /** The window's menu under a pill (the pages' kit). */
  readonly menu: (anchor: Element, entries: readonly MenuItem[]) => void
  /** An ask of the window's own (`llx`). */
  readonly send: (ask: { readonly llx: string } & Readonly<Record<string, unknown>>) => void
}

export const Pills = memo(function Pills({ git, count, menu, send }: PillsProps) {
  const pills = pillsOf(git, count)
  if (!pills || !git) return null
  const { branch, changes } = pills
  return <div className="pills" role="group" aria-label="Project">
    <button type="button" className="pill" title={branch.tip} aria-label={branch.tip} aria-haspopup="menu"
      onClick={(event) => menu(event.currentTarget, branchMenu(git, (op) => send({ llx: 'git', op })))}>
      <i className="codicon codicon-git-branch" aria-hidden="true" /><span className="name">{branch.label}</span>
    </button>
    {changes && <button type="button" className="pill" title={changes.tip} aria-label={changes.tip}
      onClick={() => send({ llx: 'show', what: 'git' })}>
      <i className="codicon codicon-diff" aria-hidden="true" /><span>{changes.count}</span>
      {changes.added !== null && <span className="add">+{changes.added}</span>}
      {changes.removed !== null && <span className="del">−{changes.removed}</span>}
    </button>}
  </div>
})
