/**
 * A file's git state as a letter and a colour, and a folder's changes inside.
 *
 * Taken from Localix Remote's web client (`apps/web/src/entities/workspace-git/lib/git-states.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */
import type { GitFile, GitState } from '../../../contracts.ts'

interface GitStateLook {
  readonly letter: string
  readonly tone: string
  /** A change in the work tree on this side. */
  readonly changed: boolean
  /** A change the index holds (an untracked file is in the work tree only). */
  readonly staged: boolean
}

/** The git states this client draws; localixd may send a newer one (protocol 5, open enums). */
type KnownGitState =
  | 'unmodified'
  | 'modified'
  | 'added'
  | 'deleted'
  | 'renamed'
  | 'copied'
  | 'type-changed'
  | 'untracked'
  | 'ignored'
  | 'conflicted'

/** How each of git's file states reads in the panels (K1): its letter and its colour. */
const GIT_STATE_LOOKS: { readonly [S in KnownGitState]: GitStateLook } = {
  unmodified: { letter: '', tone: '', changed: false, staged: false },
  modified: { letter: 'M', tone: 'text-warning', changed: true, staged: true },
  added: { letter: 'A', tone: 'text-success', changed: true, staged: true },
  deleted: { letter: 'D', tone: 'text-destructive', changed: true, staged: true },
  renamed: { letter: 'R', tone: 'text-chart-5', changed: true, staged: true },
  copied: { letter: 'C', tone: 'text-chart-5', changed: true, staged: true },
  'type-changed': { letter: 'T', tone: 'text-warning', changed: true, staged: true },
  untracked: { letter: 'U', tone: 'text-success', changed: true, staged: false },
  ignored: { letter: 'I', tone: 'text-text-faint', changed: false, staged: false },
  conflicted: { letter: '!', tone: 'text-destructive', changed: true, staged: true },
}

/** A state this client does not know is still a change: shown, with no letter of its own. */
const UNKNOWN_LOOK: GitStateLook = {
  letter: '?',
  tone: 'text-text-faint',
  changed: true,
  staged: false,
}

export const isKnownGitState = (state: GitState): state is KnownGitState =>
  Object.hasOwn(GIT_STATE_LOOKS, state)

/** How a file's git state reads; one this client does not know reads as an unnamed change. */
export const gitStateLook = (state: GitState): GitStateLook =>
  isKnownGitState(state) ? GIT_STATE_LOOKS[state] : UNKNOWN_LOOK

/** The two sides of a change: the index (staged) and the work tree. */
const GIT_SIDES = ['staged', 'changes'] as const
type GitSide = (typeof GIT_SIDES)[number]

/** What each side reads of a file: its state there, and whether it lists the file. */
const SIDE_OF: {
  readonly [S in GitSide]: {
    readonly state: (file: GitFile) => GitState
    readonly lists: (file: GitFile) => boolean
    readonly staged: boolean
  }
} = {
  staged: {
    state: (file) => file.index,
    lists: (file) => gitStateLook(file.index).staged,
    staged: true,
  },
  changes: {
    state: (file) => file.worktree,
    lists: (file) => gitStateLook(file.worktree).changed,
    staged: false,
  },
}

/** A file's state as the Files tree marks it: the work tree's change, else the index's. */
function markOf(file: GitFile): GitState {
  return SIDE_OF.changes.lists(file) ? file.worktree : file.index
}

/** The Files tree's marks: each changed file's state, and the folders that hold a change. */
export interface ChangeMarks {
  readonly files: ReadonlyMap<string, GitState>
  readonly folders: ReadonlySet<string>
}

export const NO_MARKS: ChangeMarks = { files: new Map(), folders: new Set() }

export function changeMarks(files: readonly GitFile[]): ChangeMarks {
  const marks = new Map<string, GitState>()
  const folders = new Set<string>()
  for (const file of files) {
    const state = markOf(file)
    const look = gitStateLook(state)
    if (!look.changed && !look.staged) continue
    marks.set(file.path, state)
    const parts = file.path.split('/')
    for (let depth = 1; depth < parts.length; depth += 1) {
      folders.add(parts.slice(0, depth).join('/'))
    }
  }
  return { files: marks, folders }
}
