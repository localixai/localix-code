/**
 * The Git panel's repository picker, as the desktop's: a project folder that holds several
 * repositories shows one at a time, named first in the branch row; its menu lists each with its
 * branch and how many files changed in it. With one repository it is not drawn.
 */
import type { Repo } from '@localix-code/view/git'

import { Menu } from '../controls/menu.tsx'
import { Icon } from '../icons/icon.tsx'
import { FOCUS, ROW } from '../kit/classes.ts'
import { cn } from '../kit/cn.ts'

const changes = (count: number): string => `${count} ${count === 1 ? 'Change' : 'Changes'}`

/** What a repository's menu row says under its name: its branch, and what changed in it. */
const repoDetail = (repo: Repo): string =>
  `${repo.branch ?? 'Detached'}${repo.changes > 0 ? ` · ${changes(repo.changes)}` : ''}`

export function RepoPicker(props: {
  readonly repos: readonly Repo[]
  /** The folder of the one shown; `''` the project. */
  readonly at: string
  readonly pick: (folder: string) => void
  readonly off: boolean
}) {
  const { repos, at } = props
  const shown = repos.find((repo) => repo.folder === at) ?? repos[0]
  if (repos.length < 2 || shown === undefined) return null
  const others = repos.filter((repo) => repo !== shown && repo.changes > 0).length
  const told = `Repository ${shown.name}${others > 0 ? `, ${others} other${others === 1 ? '' : 's'} with changes` : ''}`
  return (
    <Menu
      label="Repositories"
      align="start"
      side="bottom"
      fixed
      entries={repos.map((repo) => ({
        id: repo.folder,
        label: repo.name,
        detail: repoDetail(repo),
        checked: repo.folder === shown.folder,
      }))}
      pick={(entry) => {
        if (entry.id !== shown.folder) props.pick(entry.id)
      }}
      trigger={(trigger) => (
        <button
          {...trigger}
          type="button"
          disabled={props.off}
          aria-label={told}
          title={told}
          className={cn(
            ROW.base,
            ROW.hover,
            FOCUS,
            'flex h-7 max-w-32 shrink-0 items-center gap-1.5 px-1.5 text-xs text-foreground',
          )}
        >
          <Icon name="folder" size={14} className="shrink-0 text-text-soft" />
          <span className="truncate">{shown.name}</span>
          <Icon name="chevron-down" size={12} className="shrink-0 opacity-60" />
        </button>
      )}
    />
  )
}
