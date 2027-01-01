/**
 * The chips over the composer: on a phone the project, which opens the sheet of where the person works
 * (`workspace/where-sheet.tsx`, only where the window has one: `useWhereAnswered`); the
 * workspace's branch, with the commits to push and to pull, and
 * its uncommitted changes (their lines, or how many files where those are not known), as the host reads them (`WorkspaceView.git`). The branch opens the
 * host's own picker (a switch, or a new branch), the changes its own Git view. A chip is drawn
 * only where the host does what it opens (`branch.pick`, `changes.show`), and the Git chips only
 * where the workspace is a repository. Quiet words as the composer's own chips are, in the ui's
 * sideways row: a narrow chat scrolls them, never narrows them. Where the chips stood for the
 * folder at the last visit (`kept-chips.ts`), their row holds its place, empty, until the folder's
 * Git is read, so the composer does not move as they come.
 */
import type { WorkspaceView } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { memo, useEffect, useRef } from 'react'

import { useCan } from '../abilities.tsx'
import { useHost } from '../host.tsx'
import { Icon } from '../icons/icon.tsx'
import { gitChips } from '../lib/git-chips.ts'
import { chipsStood, keepChips } from '../lib/kept-chips.ts'
import { usePhoneWindow } from '../lib/screen.ts'
import { useEdges } from '../lib/use-edges.ts'
import { baseName } from '../workspace/place-entries.tsx'
import { openWhere, useWhereAnswered } from '../workspace/where.ts'

/**
 * Keeps, for the next load, whether this read of the folder's Git showed chips (`drawn`), and
 * says whether their place is held now: the folder's Git is not read yet, and they stood for it
 * at the last visit.
 */
function useKeptPlace(workspace: WorkspaceView, drawn: boolean): boolean {
  const folder = workspace.folders[0]?.path ?? null
  const known = workspace.gitKnown
  // An unread folder changes nothing kept.
  useEffect(() => {
    if (folder !== null && known) keepChips(folder, drawn)
  }, [folder, known, drawn])
  return folder !== null && !known && chipsStood(folder)
}

/** The project's pill: its folder's name, a press that opens the sheet of where to work. */
function WherePill({ folder }: { readonly folder: string | null }) {
  const name = folder === null ? 'Projects' : baseName(folder)
  return (
    <button
      type="button"
      className="lx-git-chip"
      title={folder ?? 'Projects and computers'}
      aria-label={folder === null ? 'Projects and computers' : `Project ${name}, change`}
      aria-haspopup="dialog"
      onClick={openWhere}
    >
      <Icon name="folder" size={13} />
      <span className="lx-git-chip-name">{name}</span>
    </button>
  )
}

/** The project's pill, where a sheet answers it: on a phone alone, since the window's title says the project already. */
function useWherePill({ folders }: WorkspaceView): ReactNode {
  const phone = usePhoneWindow()
  const answered = useWhereAnswered()
  return answered && phone ? <WherePill folder={folders[0]?.path ?? null} /> : null
}

type Chips = NonNullable<ReturnType<typeof gitChips>>

/** The branch, with the commits to push and to pull; a press opens the host's branch picker. */
function BranchChip({ branch }: { readonly branch: Chips['branch'] }) {
  const host = useHost()
  return (
    <button
      type="button"
      className="lx-git-chip"
      title={branch.tip}
      aria-label={branch.tip}
      aria-haspopup="menu"
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        host.post({ type: 'branch.pick', at: { x: box.left, y: box.top } })
      }}
    >
      <Icon name="branch" size={13} />
      <span className="lx-git-chip-name">{branch.label}</span>
      {branch.ahead > 0 ? <span>↑{branch.ahead}</span> : null}
      {branch.behind > 0 ? <span>↓{branch.behind}</span> : null}
    </button>
  )
}

/** The uncommitted changes, with the lines added and removed; a press opens the Git view. */
function ChangesChip({ changes }: { readonly changes: NonNullable<Chips['changes']> }) {
  const host = useHost()
  return (
    <button
      type="button"
      className="lx-git-chip"
      title={changes.tip}
      aria-label={changes.tip}
      onClick={() => host.post({ type: 'changes.show' })}
    >
      <Icon name="diff" size={13} />
      {changes.added === null && changes.removed === null ? <span>{changes.count}</span> : null}
      {changes.added !== null ? <span className="lx-added">+{changes.added}</span> : null}
      {changes.removed !== null ? <span className="lx-removed">−{changes.removed}</span> : null}
    </button>
  )
}

export const GitChips = memo(function GitChips({
  workspace,
}: {
  readonly workspace: WorkspaceView
}) {
  const picks = useCan('branch.pick')
  const shows = useCan('changes.show')
  const chips = gitChips(workspace.git, workspace.changes)
  const changes = shows ? (chips?.changes ?? null) : null
  const drawn = chips !== null && (picks || changes !== null)
  const held = useKeptPlace(workspace, drawn)
  const pill = useWherePill(workspace)
  if (chips === null || !drawn) {
    if (pill !== null) return <GitRow>{pill}</GitRow>
    return held ? <div className="lx-git-chips lx-git-chips-held" aria-hidden="true" /> : null
  }
  return (
    <GitRow>
      {pill}
      {picks ? <BranchChip branch={chips.branch} /> : null}
      {changes ? <ChangesChip changes={changes} /> : null}
    </GitRow>
  )
})

/** The row itself, mounted only with its chips, so its edges are measured from its first frame. */
function GitRow({ children }: { readonly children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null)
  const edges = useEdges(row)
  return (
    <div
      ref={row}
      className="lx-git-chips lx-across"
      role="group"
      aria-label="Project and Git"
      data-fade-start={edges.start ? '' : undefined}
      data-fade-end={edges.end ? '' : undefined}
    >
      {children}
    </div>
  )
}
