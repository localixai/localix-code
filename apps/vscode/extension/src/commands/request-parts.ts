/**
 * The composer parts of the two requests the start page and the palette make, pure: the
 * workspace's problems with "Fix these problems.", and each repository's changes (staged too
 * when there are any) with "Review these changes." (nothing without changes).
 */
import type { DraftPart } from '@localix-code/contracts'

import type { RepoSummary } from '../context/git.ts'

export function changeRefs(repos: readonly RepoSummary[]): readonly DraftPart[] {
  return repos.flatMap((repo): DraftPart[] => [
    { kind: 'ref', ref: { kind: 'changes', folder: repo.folder, scope: 'working' } },
    ...(repo.staged > 0
      ? [{ kind: 'ref', ref: { kind: 'changes', folder: repo.folder, scope: 'staged' } } as const]
      : []),
  ])
}

export function fixProblemsParts(): readonly DraftPart[] {
  return [
    { kind: 'ref', ref: { kind: 'problems', path: null } },
    { kind: 'text', text: ' Fix these problems.' },
  ]
}

export function reviewChangesParts(repos: readonly RepoSummary[]): readonly DraftPart[] {
  const refs = changeRefs(repos)
  return refs.length === 0 ? [] : [...refs, { kind: 'text', text: ' Review these changes.' }]
}
