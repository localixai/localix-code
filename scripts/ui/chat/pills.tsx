//! The pills over the composer: the project's branch, and its uncommitted changes with the lines
//! added and taken away. Each is a quiet button of the token radius (`.pill`), a tint at rest so
//! it reads as one; the row is not there where the folder is no repository.
import React, { memo } from 'react'
import { Icon } from './primitives'
import { branchMenu, pillsOf, type Git, type GitOp } from './git-pills'
import type { Bridge } from './app'
import type { ContextRef } from './sources'

interface PillsProps {
  readonly git: Git | null
  /** How many files changed. */
  readonly count: number
  readonly menu: Bridge['menuUnder']
  readonly act: (op: GitOp) => unknown
  readonly show: (what: Pick<ContextRef, 'kind' | 'source'>) => unknown
}

export const Pills = memo(function Pills({ git, count, menu, act, show }: PillsProps) {
  const pills = pillsOf(git, count)
  if (!pills) return null
  const { branch, changes } = pills
  return <div className="pills" role="group" aria-label="Project">
    <button type="button" className="pill" title={branch.tip} aria-label={branch.tip} aria-haspopup="menu"
      onClick={(e) => { if (git) menu(e.currentTarget, branchMenu(git, act)) }}>
      <Icon name="branch" /><span className="name">{branch.label}</span>
    </button>
    {changes && <button type="button" className="pill" title={changes.tip} aria-label={changes.tip}
      onClick={() => show({ kind: 'context', source: 'changes' })}>
      <Icon name="diff" /><span>{changes.count}</span>
      {changes.added !== null && <span className="add">+{changes.added}</span>}
      {changes.removed !== null && <span className="del">−{changes.removed}</span>}
    </button>}
  </div>
})
