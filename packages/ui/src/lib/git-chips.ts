/**
 * The chips over the composer, pure: the workspace's branch (else HEAD's commit) with the commits
 * to push and to pull, and its uncommitted changes with the lines added and taken away where the
 * host counted them; none at all where the workspace is no repository, and no changes chip when
 * nothing changed. Each chip's tip says what it is and what it opens.
 */
import type { GitView } from '@localix-code/contracts'

interface BranchChip {
  readonly label: string
  readonly ahead: number
  readonly behind: number
  readonly tip: string
}

interface ChangesChip {
  readonly count: number
  readonly added: number | null
  readonly removed: number | null
  readonly tip: string
}

export interface GitChips {
  readonly branch: BranchChip
  readonly changes: ChangesChip | null
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

function syncText(ahead: number, behind: number): string {
  const parts = [
    ahead > 0 ? `${plural(ahead, 'commit')} to push` : '',
    behind > 0 ? `${plural(behind, 'commit')} to pull` : '',
  ].filter(Boolean)
  return parts.length === 0 ? '' : `, ${parts.join(', ')}`
}

export function gitChips(git: GitView | null, changed: number): GitChips | null {
  if (git === null) return null
  const where = git.branch === null ? `Detached at ${git.head}` : `Branch ${git.branch}`
  const counted =
    git.added !== null && git.removed !== null
      ? `, ${plural(git.added, 'line')} added, ${git.removed} removed`
      : ''
  return {
    branch: {
      label: git.branch ?? git.head,
      ahead: git.ahead,
      behind: git.behind,
      tip: `${where}${syncText(git.ahead, git.behind)}: switch branches`,
    },
    changes:
      changed > 0
        ? {
            count: changed,
            added: git.added,
            removed: git.removed,
            tip: `${plural(changed, 'changed file')}${counted}: show ${changed === 1 ? 'it' : 'them'} in Git`,
          }
        : null,
  }
}
