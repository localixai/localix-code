/**
 * The composer parts of the requests the start page, the palette and the editor's menus make,
 * pure: the workspace's problems with "Fix these problems.", each repository's changes (staged
 * too when there are any) with "Review these changes." (nothing without changes), a selection to
 * explain, review or write tests for, and a failed test with its message.
 */
import type { DraftPart, Lines } from '@localix-code/contracts'

import type { RepoSummary } from '../project/project-git.ts'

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

function aboutSelection(path: string, lines: Lines, ask: string): DraftPart[] {
  return [
    { kind: 'ref', ref: { kind: 'selection', path, lines } },
    { kind: 'text', text: ` ${ask}` },
  ]
}

export function explainParts(path: string, lines: Lines): DraftPart[] {
  return aboutSelection(path, lines, 'Explain this code: what it does and why.')
}

export function reviewParts(path: string, lines: Lines): DraftPart[] {
  return aboutSelection(path, lines, 'Review this code: bugs, edge cases and anything unclear.')
}

export function testsParts(path: string, lines: Lines): DraftPart[] {
  return aboutSelection(
    path,
    lines,
    'Write tests for this code, like the tests beside it, and run them.',
  )
}

/** A failed test as the Test Explorer gives it: its name, where it is, what it said. */
export interface TestFailure {
  readonly name: string
  readonly path: string | null
  readonly lines: Lines | null
  readonly message: string
}

/** One failure's message is cut here, so a long log cannot fill the agent's context. */
const MESSAGE_LIMIT = 4_000

export function testFailureParts(failure: TestFailure): DraftPart[] {
  const message =
    failure.message.length > MESSAGE_LIMIT
      ? `${failure.message.slice(0, MESSAGE_LIMIT)}…`
      : failure.message
  const ask = `The test "${failure.name}" fails:\n\n${message}\n\nFind the cause, fix it and run the test again.`
  const place: DraftPart[] =
    failure.path === null
      ? []
      : [
          {
            kind: 'ref',
            ref:
              failure.lines === null
                ? { kind: 'file', path: failure.path, lines: null }
                : { kind: 'selection', path: failure.path, lines: failure.lines },
          },
        ]
  return [...place, { kind: 'text', text: place.length > 0 ? ` ${ask}` : ask }]
}
