//! The Git view's repository picker: a project folder that holds several repositories shows one at
//! a time, named first in the band; its menu (the system's) lists each with its branch and changes.
import React from 'react'
import { Glyph } from './git-glyphs'
import type { Repo } from '@localix-code/view/git'
import { nth } from '../shared/nth'

const changes = (count: number) => `${count} ${count === 1 ? 'Change' : 'Changes'}`

// What a repository's menu row says under its name: its branch, and what changed in it.
const repoDetail = (repo: Repo) =>
  `${repo.branch ?? 'Detached'}${repo.changes ? ` · ${changes(repo.changes)}` : ''}`

export function RepoPicker({
  repos,
  at,
  pick,
  off,
}: {
  repos: Repo[]
  at: string
  pick: (folder: string) => void
  off?: boolean
}) {
  if (repos.length < 2) return null
  const shown = repos.find((repo) => repo.folder === at) ?? nth(repos, 0)
  function menu(event: React.MouseEvent<HTMLButtonElement>) {
    menuUnder(
      event.currentTarget,
      repos.map((repo) => ({
        label: repo.name,
        detail: repoDetail(repo),
        marked: repo.folder === shown.folder,
        run: () => {
          if (repo.folder !== shown.folder) pick(repo.folder)
        },
      })),
    )
  }
  const others = repos.filter((repo) => repo !== shown && repo.changes).length
  const told = `Repository ${shown.name}${others ? `, ${others} other${others === 1 ? '' : 's'} with changes` : ''}`
  return (
    <button
      type="button"
      className="btn plain git-repo"
      aria-haspopup="menu"
      disabled={off}
      aria-label={told}
      title={told}
      onClick={menu}
    >
      <Glyph name="folder" />
      <span className="git-repo-name">{shown.name}</span>
    </button>
  )
}
