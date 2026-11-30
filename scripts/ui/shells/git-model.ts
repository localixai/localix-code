//! What the Git view is told (the host's state) and the rows it draws from it: groups, folders, files.

export type Status = 'M' | 'A' | 'D' | 'R' | 'C' | 'T' | 'U' | '!'
export type Entry = {
  path: string; from: string | null; status: Status; picture: string | null
  added: number | null; removed: number | null
}
export type Group = 'conflicts' | 'staged' | 'changes'
export type Failure = { title: string; line: string; output: string; hint?: string | null }
export type State = {
  seq: number; repo: 'ok' | 'none' | 'no-git'
  branch: string | null; head: string | null; detached: boolean
  upstream: string | null; ahead: number; behind: number; remote: boolean
  operation: null | 'merge' | 'rebase' | 'cherry-pick' | 'revert'
  lastCommit: { summary: string; pushed: boolean } | null
  branches: { name: string; current: boolean }[]
  conflicts: Entry[]; staged: Entry[]; changes: Entry[]
  more: number; busy: string | null; error: Failure | null
  // The repositories of the project (the root's folder is ''), and the one this state is of.
  repos?: Repo[]; at?: string
}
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

export const GROUPS: { id: Group; title: string }[] = [
  { id: 'conflicts', title: 'Merge Changes' },
  { id: 'staged', title: 'Staged Changes' },
  { id: 'changes', title: 'Changes' },
]

// Whether `next` is to be shown over `shown`: a state older than the one shown is dropped.
export const newer = (shown: State | null, next: State) => !shown || next.seq >= shown.seq

// A row of the tree. Keys are the group and the path (a folder's ends in `/`), so a fold and the
// pick hold across states.
export type Row =
  | { kind: 'group'; key: string; group: Group; depth: number; title: string; count: number; open: boolean }
  | { kind: 'folder'; key: string; group: Group; depth: number; label: string; path: string; open: boolean; count: number }
  | { kind: 'file'; key: string; group: Group; depth: number; entry: Entry; folder: string }

type Folder = { name: string; path: string; folders: Map<string, Folder>; files: Entry[]; count: number }
const folderOf = (name: string, path: string): Folder => ({ name, path, folders: new Map(), files: [], count: 0 })
const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })
export const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1)
export const dirname = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

function arrange(entries: Entry[]) {
  const root = folderOf('', '')
  for (const entry of entries) {
    let at = root
    root.count++
    for (const name of entry.path.split('/').slice(0, -1)) {
      let next = at.folders.get(name)
      if (!next) at.folders.set(name, next = folderOf(name, `${at.path}${name}/`))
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
      for (const entry of [...entries].sort((a, b) => byName(a.path, b.path))) {
        out.push({ kind: 'file', key: key + entry.path, group: id, depth: 2, entry, folder: dirname(entry.path) })
      }
    } else walk(arrange(entries), id, 2, closed, out)
  }
  return out
}

function walk(node: Folder, group: Group, depth: number, closed: ReadonlySet<string>, out: Row[]) {
  for (const first of [...node.folders.values()].sort((a, b) => byName(a.name, b.name))) {
    let last = first, label = first.name
    while (!last.files.length && last.folders.size === 1) {
      last = last.folders.values().next().value as Folder
      label += `/${last.name}`
    }
    const key = `${group}:${last.path}`, open = !closed.has(key)
    out.push({ kind: 'folder', key, group, depth, label, path: last.path, open, count: last.count })
    if (open) walk(last, group, depth + 1, closed, out)
  }
  for (const entry of [...node.files].sort((a, b) => byName(basename(a.path), basename(b.path)))) {
    out.push({ kind: 'file', key: `${group}:${entry.path}`, group, depth, entry, folder: dirname(entry.path) })
  }
}

// What a row says to assistive tools: "src/a.rs, Modified, staged".
export function spoken(row: Row) {
  const where = row.group === 'staged' ? 'staged' : row.group === 'changes' ? 'not staged' : 'merge change'
  if (row.kind === 'group') return `${row.title}, ${row.count} ${row.count === 1 ? 'file' : 'files'}`
  if (row.kind === 'folder') return `${row.path.slice(0, -1)}, folder, ${row.count} ${row.count === 1 ? 'file' : 'files'}, ${where}`
  const { path, from, status } = row.entry
  const word = LETTERS[status]?.word ?? status
  return `${path}, ${word}${from ? ` from ${from}` : ''}, ${where}`
}

// The paths a row stands for in an operation: a file's own, a folder's with its `/`.
export const target = (row: Row) => row.kind === 'file' ? row.entry.path : row.kind === 'folder' ? row.path : null

// Whether anything tracked changed, so "Commit Tracked" can stage it.
export const trackedChanges = (state: State) => state.changes.some((entry) => entry.status !== 'U')
