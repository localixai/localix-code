/**
 * The words of a failed Git operation, for the failure block every Git view shows: the common
 * cases of what Git prints get a title and a hint, anything else the operation's title and Git's
 * last error line; a refusal localixd named (`GitRefusal`) is worded by its kind. The desktop's
 * host words them the same (`apps/desktop/src/git/failure.rs`), until localixd words them itself.
 */
import type { Failure } from '@localix-code/view/git'

/** The most of Git's output a failure keeps: its last lines. */
const KEPT = 200

const IDENTITY =
  'Set your name and email once in a terminal: git config --global user.name "Your Name" and git config --global user.email you@example.com.'

interface Case {
  readonly says: readonly string[]
  readonly title: string | null
  readonly hint: string
}

const CASES: readonly Case[] = [
  {
    says: ['nothing to commit', 'no changes added to commit'],
    title: 'Nothing to commit',
    hint: 'Stage changes first.',
  },
  { says: ['empty commit message'], title: null, hint: 'Write a message, then commit.' },
  {
    says: ['Please tell me who you are', 'unable to auto-detect email address', 'empty ident name'],
    title: null,
    hint: IDENTITY,
  },
  {
    says: ['CONFLICT (', 'Automatic merge failed', 'fix conflicts', 'needs merge'],
    title: 'Merge conflicts',
    hint: 'Resolve the conflicts, stage the files, then commit.',
  },
  {
    says: ['[rejected]', 'non-fast-forward', '(fetch first)'],
    title: 'Push rejected',
    hint: 'Pull first, then push.',
  },
  {
    says: ['has no upstream branch', 'no tracking information'],
    title: 'No upstream branch',
    hint: 'Push to publish the branch first.',
  },
  {
    says: [
      'could not read Username',
      'could not read Password',
      'terminal prompts disabled',
      'Authentication failed',
      'Permission denied (publickey',
      'Host key verification failed',
    ],
    title: null,
    hint: 'Git needs credentials. Run the command once in a terminal.',
  },
  {
    says: ['not a git repository'],
    title: 'Not a Git repository',
    hint: 'Initialize a repository first.',
  },
  {
    says: ['reconcile divergent branches'],
    title: null,
    hint: 'The branches went apart. Set pull.rebase, or pull once in a terminal.',
  },
  { says: ['would be overwritten by'], title: null, hint: 'Commit or stash your changes first.' },
  {
    says: ["index.lock': File exists"],
    title: null,
    hint: 'Another Git process is at work in this repository. Wait for it, then try again.',
  },
]

const lastLines = (said: string, most: number): string => {
  const lines = said.trimEnd().split('\n')
  return lines.slice(Math.max(0, lines.length - most)).join('\n')
}

/** Git's own line of what went wrong: its last `error:` or `fatal:`, else "nothing to commit". */
function errorLine(said: string): string | null {
  const lines = said
    .split('\n')
    .toReversed()
    .map((line) => line.trim())
  return (
    lines.find((line) => line.startsWith('error:') || line.startsWith('fatal:')) ??
    lines.find(
      (line) => line.startsWith('nothing to commit') || line.startsWith('no changes added'),
    ) ??
    null
  )
}

/** `what` ("Commit", "Push") failed, Git having said `said`. */
export function failure(what: string, said: string): Failure {
  const line = errorLine(said)
  const known = CASES.find((one) => one.says.some((words) => said.includes(words)))
  const hook = !known && what === 'Commit' && line === null && said.trim() !== ''
  const title = known?.title ?? (hook ? 'A hook stopped the commit' : `${what} failed`)
  const last = said
    .split('\n')
    .toReversed()
    .map((one) => one.trim())
    .find((one) => one !== '')
  return {
    title,
    line: line ?? last ?? 'Git said nothing.',
    output: lastLines(said, KEPT),
    hint: known?.hint ?? null,
  }
}

/** What localixd says of a Git change it refused (`GitRefusal`, the error's `data`). */
export interface Refusal {
  readonly kind: string
  readonly message: string
  readonly output?: string | undefined
}

const BY_KIND: Readonly<
  Record<string, { readonly title: string | null; readonly hint: string | null }>
> = {
  'nothing-staged': { title: 'Nothing to commit', hint: 'Stage changes first.' },
  'not-a-repository': { title: 'Not a Git repository', hint: 'Initialize a repository first.' },
  'no-git': { title: 'Git is not installed.', hint: null },
  'would-overwrite': { title: null, hint: 'Commit or stash your changes first.' },
  'no-remote': { title: null, hint: 'Add a remote in a terminal first.' },
  unreached: { title: null, hint: 'Start localixd, then try again.' },
  'no-identity': { title: null, hint: IDENTITY },
}

/** `what` was refused by localixd: by its kind, or by Git's own output when it ran. */
export function refused(what: string, refusal: Refusal): Failure {
  if (refusal.output !== undefined && refusal.output.trim() !== '') {
    return failure(what, refusal.output)
  }
  const known = BY_KIND[refusal.kind]
  if (known === undefined) return failure(what, refusal.message)
  return {
    title: known.title ?? `${what} failed`,
    line: refusal.message,
    output: '',
    hint: known.hint,
  }
}
