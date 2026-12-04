/**
 * The chips over the composer: the workspace's branch, with the commits to push and to pull, and
 * its uncommitted changes, as the host reads them (`WorkspaceView.git`). The branch opens the
 * host's own picker (a switch, or a new branch), the changes its own Git view. A chip is drawn
 * only where the host does what it opens (`branch.pick`, `changes.show`), and the row only where
 * the workspace is a repository. Quiet buttons framed as the composer under them is.
 */
import type { WorkspaceView } from '@localix-code/contracts'
import { memo } from 'react'

import { useCan } from '../abilities.tsx'
import { useHost } from '../host.tsx'
import { Icon } from '../icons/icon.tsx'
import { gitChips } from '../lib/git-chips.ts'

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
  if (chips === null || (!picks && changes === null)) return null
  const { branch } = chips
  return (
    <div className="lx-git-chips" role="group" aria-label="Git">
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
    </div>
  )
})
