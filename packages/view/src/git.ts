/**
 * A project's Git as every Git view draws it, pure: the state a host tells (what localixd's
 * `git/status` and `git/branches` answer), the rows drawn from it (groups, folders, files), what
 * each row says to assistive tools, and what the commit and sync buttons say and do now. Every
 * host's Git view draws from it.
 */
export type Status = 'M' | 'A' | 'D' | 'R' | 'C' | 'T' | 'U' | '!'
export type Entry = {
  path: string
  from: string | null
  status: Status
  picture: string | null
  added: number | null
  removed: number | null
}
export type Group = 'conflicts' | 'staged' | 'changes'
export type Failure = { title: string; line: string; output: string; hint?: string | null }
export type State = {
  seq: number
  repo: 'ok' | 'none' | 'no-git'
  branch: string | null
  head: string | null
  detached: boolean
  upstream: string | null
  ahead: number
  behind: number
  remote: boolean
  operation: null | 'merge' | 'rebase' | 'cherry-pick' | 'revert'
  lastCommit: { summary: string; pushed: boolean } | null
  branches: { name: string; current: boolean }[]
  conflicts: Entry[]
  staged: Entry[]
  changes: Entry[]
  more: number
  busy: string | null
  error: Failure | null
  // The repositories of the project (the root's folder is ''), and the one this state is of.
  repos?: Repo[]
  at?: string
}
/** One operation a Git view asks of its host, by what the person pressed. */
export type GitOp =
  | { readonly op: 'stage' | 'unstage' | 'discard'; readonly paths: readonly string[] }
  | { readonly op: 'stage-all' | 'unstage-all' | 'discard-all' }
  | {
      readonly op: 'commit'
      readonly message: string
      readonly amend: boolean
      /** Nothing staged: commit every tracked change ("Commit Tracked"). */
      readonly tracked: boolean
    }
  | { readonly op: 'checkout' | 'new-branch'; readonly branch: string }
  | { readonly op: 'undo-commit' | 'fetch' | 'pull' | 'push' | 'init' }

export type Repo = { folder: string; name: string; branch: string | null; changes: number }

// Each letter's word for assistive tools and its colour token; the letter is never the only sign.
export const LETTERS: Record<Status, { word: string; colour: string }> = {
  M: { word: 'Modified', colour: 'orange' },
  A: { word: 'Added', colour: 'green' },
  U: { word: 'Untracked', colour: 'green' },
  D: { word: 'Deleted', colour: 'red' },
  R: { word: 'Renamed', colour: 'blue' },
  C: { word: 'Copied', colour: 'blue' },
  T: { word: 'Type changed', colour: 'orange' },
  '!': { word: 'Conflict', colour: 'red' },
}

const GROUPS: { id: Group; title: string }[] = [
  { id: 'conflicts', title: 'Merge Changes' },
  { id: 'staged', title: 'Staged Changes' },
  { id: 'changes', title: 'Changes' },
]

// Whether `next` is to be shown over `shown`: a state older than the one shown is dropped.
export const newer = (shown: State | null, next: State) => !shown || next.seq >= shown.seq

// A row of the tree. Keys are the group and the path (a folder's ends in `/`), so a fold and the
// pick hold across states.
export type Row =
  | {
      kind: 'group'
      key: string
      group: Group
      depth: number
      title: string
      count: number
      open: boolean
    }
  | {
      kind: 'folder'
      key: string
      group: Group
      depth: number
      label: string
      path: string
      open: boolean
      count: number
    }
  | { kind: 'file'; key: string; group: Group; depth: number; entry: Entry; folder: string }

type Folder = {
  name: string
  path: string
  folders: Map<string, Folder>
  files: Entry[]
  count: number
}
const folderOf = (name: string, path: string): Folder => ({
  name,
  path,
  folders: new Map(),
  files: [],
  count: 0,
})
const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })
export const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const dirname = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

function arrange(entries: Entry[]) {
  const root = folderOf('', '')
  for (const entry of entries) {
    let at = root
    root.count++
    for (const name of entry.path.split('/').slice(0, -1)) {
      let next = at.folders.get(name)
      if (!next) at.folders.set(name, (next = folderOf(name, `${at.path}${name}/`)))
      next.count++
      at = next
    }
    at.files.push(entry)
  }
  return root
}

// The rows of a state, from the top: each group with something in it, then its entries as a
// tree (single-child folder chains in one row) or as a list, under what is open.
export function rows(state: State, list: boolean, closed: ReadonlySet<string>): Row[] {
  const out: Row[] = []
  for (const { id, title } of GROUPS) {
    const entries = state[id]
    if (!entries.length) continue
    const key = `${id}:`
    const open = !closed.has(key)
    out.push({ kind: 'group', key, group: id, depth: 1, title, count: entries.length, open })
    if (!open) continue
    if (list) {
      for (const entry of entries.toSorted((a, b) => byName(a.path, b.path))) {
        out.push({
          kind: 'file',
          key: key + entry.path,
          group: id,
          depth: 2,
          entry,
          folder: dirname(entry.path),
        })
      }
    } else walk(arrange(entries), { group: id, depth: 2, closed, out })
  }
  return out
}

/** Where a walk is: the group, the depth of its rows, the folds shut and the rows so far. */
type Walk = { group: Group; depth: number; closed: ReadonlySet<string>; out: Row[] }

function walk(node: Folder, at: Walk) {
  const { group, depth, closed, out } = at
  for (const first of [...node.folders.values()].toSorted((a, b) => byName(a.name, b.name))) {
    let last = first,
      label = first.name
    while (!last.files.length && last.folders.size === 1) {
      last = last.folders.values().next().value as Folder
      label += `/${last.name}`
    }
    const key = `${group}:${last.path}`,
      open = !closed.has(key)
    out.push({ kind: 'folder', key, group, depth, label, path: last.path, open, count: last.count })
    if (open) walk(last, { ...at, depth: depth + 1 })
  }
  for (const entry of node.files.toSorted((a, b) => byName(basename(a.path), basename(b.path)))) {
    out.push({
      kind: 'file',
      key: `${group}:${entry.path}`,
      group,
      depth,
      entry,
      folder: dirname(entry.path),
    })
  }
}

/** One handler per kind of row, each given its own kind (LS-TYPE-3). */
export type ByKind<T> = { readonly [K in Row['kind']]: (row: Extract<Row, { kind: K }>) => T }

/** `row` handled by its kind's entry in `table`. */
export const byKind = <T>(row: Row, table: ByKind<T>): T =>
  (table[row.kind] as (row: Row) => T)(row)

export type FileRow = Extract<Row, { kind: 'file' }>

const FILE: ByKind<boolean> = { group: () => false, folder: () => false, file: () => true }

/** Whether `row` is a file's (else a group or a folder, which fold). */
export const isFile = (row: Row): row is FileRow => byKind(row, FILE)

const WHERE: Readonly<Record<Group, string>> = {
  staged: 'staged',
  changes: 'not staged',
  conflicts: 'merge change',
}

const files = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`

const SPOKEN: ByKind<string> = {
  group: (row) => `${row.title}, ${files(row.count)}`,
  folder: (row) => `${row.path.slice(0, -1)}, folder, ${files(row.count)}, ${WHERE[row.group]}`,
  file: (row) => {
    const { path, from, status } = row.entry
    const word = LETTERS[status]?.word ?? status
    return `${path}, ${word}${from ? ` from ${from}` : ''}, ${WHERE[row.group]}`
  },
}

// What a row says to assistive tools: "src/a.rs, Modified, staged".
export const spoken = (row: Row): string => byKind(row, SPOKEN)

const TARGETS: ByKind<string | null> = {
  group: () => null,
  folder: (row) => row.path,
  file: (row) => row.entry.path,
}

// The paths a row stands for in an operation: a file's own, a folder's with its `/`.
export const target = (row: Row): string | null => byKind(row, TARGETS)

/** The letters of a tracked file's change: all but untracked. */
const TRACKED: ReadonlySet<Status> = new Set(['M', 'A', 'D', 'R', 'C', 'T', '!'])

// Number of tracked changes waiting outside the index, so Commit Tracked can stage them.
export const trackedCount = (state: State) =>
  state.changes.filter((entry) => TRACKED.has(entry.status)).length

// Whether anything tracked changed, so "Commit Tracked" can stage it.
export const trackedChanges = (state: State) => trackedCount(state) > 0

/** What the commit button says and does now: Commit (something staged), Commit Tracked (nothing
 * staged, tracked files changed), or off with why. */
/**
 * Whether anything waits to be committed: a staged change, or a tracked one Commit Tracked takes.
 * With nothing, the message field and its button are not shown at all.
 */
export const hasCommit = (state: State): boolean => state.staged.length > 0 || trackedChanges(state)

export function commitButton(state: State, message: string, busy: string | null) {
  const tracked = !state.staged.length && trackedChanges(state)
  const label = busy === 'commit' ? 'Committing…' : tracked ? 'Commit Tracked' : 'Commit'
  const why =
    !state.staged.length && !tracked
      ? 'Nothing to commit'
      : !message.trim()
        ? 'Write a message to commit'
        : busy
          ? null
          : ''
  return { label, tracked, off: why !== '', why: why || undefined }
}

/** An operation under way, in the words a branch row shows beside the branch. */
export const DOING: Readonly<Record<string, string>> = {
  merge: 'Merging',
  rebase: 'Rebasing',
  'cherry-pick': 'Cherry-Picking',
  revert: 'Reverting',
}

/** The operations that go over the network: the sync button turns while one runs. */
export const NETWORK: ReadonlySet<string> = new Set(['fetch', 'pull', 'push'])

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

/** What the sync button does: pull what is behind first, else push what is ahead, else fetch. */
export function syncing(state: State): {
  readonly op: 'pull' | 'push' | 'fetch'
  readonly name: string
} {
  if (state.behind) return { op: 'pull', name: `Pull ${plural(state.behind, 'Commit')}` }
  if (state.ahead) return { op: 'push', name: `Push ${plural(state.ahead, 'Commit')}` }
  return { op: 'fetch', name: 'Fetch' }
}
