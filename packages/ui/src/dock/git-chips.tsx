/**
 * The chips over the composer: the workspace's branch, with the commits to push and to pull, and
 * its uncommitted changes, as the host reads them (`WorkspaceView.git`). The branch opens the
 * host's own picker (a switch, or a new branch), the changes its own Git view. A chip is drawn
 * only where the host does what it opens (`branch.pick`, `changes.show`), and the row only where
 * the workspace is a repository. Quiet buttons framed as the composer under them is, in the ui's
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
import { useEdges } from '../lib/use-edges.ts'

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

export const GitChips = memo(function GitChips({
  workspace,
}: {
  readonly workspace: WorkspaceView
}) {
  const host = useHost()
  const picks = useCan('branch.pick')
  const shows = useCan('changes.show')
  const chips = gitChips(workspace.git, workspace.changes)
  const changes = shows ? (chips?.changes ?? null) : null
  const drawn = chips !== null && (picks || changes !== null)
  const held = useKeptPlace(workspace, drawn)
  if (chips === null || !drawn)
    return held ? <div className="lx-git-chips lx-git-chips-held" aria-hidden="true" /> : null
  const { branch } = chips
  return (
    <GitRow>
      {picks ? (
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
      ) : null}
      {changes ? (
        <button
          type="button"
          className="lx-git-chip"
          title={changes.tip}
          aria-label={changes.tip}
          onClick={() => host.post({ type: 'changes.show' })}
        >
          <Icon name="diff" size={13} />
          <span>{changes.count}</span>
          {changes.added !== null ? <span className="lx-added">+{changes.added}</span> : null}
          {changes.removed !== null ? <span className="lx-removed">−{changes.removed}</span> : null}
        </button>
      ) : null}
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
      aria-label="Git"
      data-fade-start={edges.start ? '' : undefined}
      data-fade-end={edges.end ? '' : undefined}
    >
      {children}
    </div>
  )
}
