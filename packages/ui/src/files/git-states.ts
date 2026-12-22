/**
 * A file's git state as a letter and a colour, and a folder's changes inside.
 *
 * Taken from Localix Remote's web client (`apps/web/src/entities/workspace-git/lib/git-states.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */
import type { GitFile, GitState } from './shapes.ts'

interface GitStateLook {
  readonly letter: string
  readonly tone: string
  /** Whether the state is a change. */
  readonly changed: boolean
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
  unmodified: { letter: '', tone: '', changed: false },
  modified: { letter: 'M', tone: 'text-warning', changed: true },
  added: { letter: 'A', tone: 'text-success', changed: true },
  deleted: { letter: 'D', tone: 'text-destructive', changed: true },
  renamed: { letter: 'R', tone: 'text-info', changed: true },
  copied: { letter: 'C', tone: 'text-info', changed: true },
  'type-changed': { letter: 'T', tone: 'text-warning', changed: true },
  untracked: { letter: 'U', tone: 'text-success', changed: true },
  ignored: { letter: 'I', tone: 'text-text-faint', changed: false },
  conflicted: { letter: '!', tone: 'text-destructive', changed: true },
}

/** A state this client does not know is still a change: shown, with no letter of its own. */
const UNKNOWN_LOOK: GitStateLook = {
  letter: '?',
  tone: 'text-text-faint',
  changed: true,
}

export const isKnownGitState = (state: GitState): state is KnownGitState =>
  Object.hasOwn(GIT_STATE_LOOKS, state)

/** How a file's git state reads; one this client does not know reads as an unnamed change. */
export const gitStateLook = (state: GitState): GitStateLook =>
  isKnownGitState(state) ? GIT_STATE_LOOKS[state] : UNKNOWN_LOOK

/** A file's state as the Files tree marks it: the work tree's change, else the index's. */
function markOf(file: GitFile): GitState {
  return gitStateLook(file.worktree).changed ? file.worktree : file.index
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
    if (!gitStateLook(state).changed) continue
    marks.set(file.path, state)
    const parts = file.path.split('/')
    for (let depth = 1; depth < parts.length; depth += 1) {
      folders.add(parts.slice(0, depth).join('/'))
    }
  }
  return { files: marks, folders }
}
