/**
 * A folder tree's rows: each open folder's entries under it, with the notes a folder shows.
 *
 * Taken from Localix Remote's web client (`apps/web/src/entities/workspace-files/lib/tree-rows.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */
import type { FileEntry } from '../../../contracts.ts'
import { ENTRY_KINDS, joinPath } from './entry-kinds.ts'
import type { TreeFilter } from './tree-filter.ts'

/** What the tree has of one folder: its entries once read, and whether a read failed. */
export interface FolderState {
  readonly entries: readonly FileEntry[] | undefined
  readonly truncated: boolean
  readonly failed: boolean
}

/** An inline field in the tree: a new entry being named in `dir`, or `from` being renamed. */
interface TreeEdit {
  readonly dir: string
  readonly folder: boolean
  /** The entry being renamed; absent for a new one. */
  readonly from?: string
}

/** A tree item: an entry of a folder read. */
export interface EntryRow {
  readonly key: string
  readonly path: string
  readonly entry: FileEntry
  readonly depth: number
  readonly folder: boolean
  readonly open: boolean
  /** Drawn because a filter matched; its name shows the match. */
  readonly filtering: boolean
  posInSet: number
  setSize: number
}

/** Why a folder shows no entries: empty, still read, unreadable, or cut by the daemon's limit. */
const TREE_NOTES = ['empty', 'loading', 'failed', 'truncated'] as const
export type TreeNote = (typeof TREE_NOTES)[number]

export interface NoteRow {
  readonly key: string
  readonly depth: number
  readonly dir: string
  readonly note: TreeNote
}

interface EditRow {
  readonly key: string
  readonly depth: number
  readonly edit: TreeEdit
}

export type TreeRow = EntryRow | NoteRow | EditRow

export const isEntryRow = (row: TreeRow): row is EntryRow => 'entry' in row

export interface FlattenInput {
  readonly folders: Readonly<Record<string, FolderState | undefined>>
  readonly expanded: ReadonlySet<string>
  readonly edit: TreeEdit | null
  readonly filter: TreeFilter | null
}

interface Place {
  readonly dir: string
  readonly depth: number
  /** The filter in force here; none once a folder's own name matched above. */
  readonly filter: TreeFilter | null
}

const note = (value: TreeNote, dir: string, depth: number): NoteRow => ({
  key: `note:${value}:${dir}`,
  depth,
  dir,
  note: value,
})

/** Why an open folder shows nothing yet, if it does. */
function noteOf(folder: FolderState | undefined): TreeNote | null {
  if (!folder?.entries) return folder?.failed ? 'failed' : 'loading'
  return null
}

/**
 * The tree read so far as one list top to bottom: drawing, the keyboard and type-ahead all read
 * this one list, so notes and fields sit exactly where they are drawn.
 */
export function flattenTree(input: FlattenInput): TreeRow[] {
  const rows: TreeRow[] = []
  walk(input, rows, { dir: '', depth: 0, filter: input.filter })
  return rows
}

/** The new entry being named in `dir`, if there is one. */
function creatingIn(edit: TreeEdit | null, dir: string): TreeEdit | null {
  return edit && edit.from === undefined && edit.dir === dir ? edit : null
}

/** One folder's rows: the field for a new entry, its entries, and its note. */
function walk(input: FlattenInput, rows: TreeRow[], place: Place): void {
  const { dir, depth, filter } = place
  const folder = input.folders[dir]
  const waiting = noteOf(folder)
  if (waiting || !folder?.entries) {
    rows.push(note(waiting ?? 'loading', dir, depth))
    return
  }
  const creating = creatingIn(input.edit, dir)
  if (creating) rows.push({ key: `edit:${dir}`, depth, edit: creating })
  const siblings = walkEntries(input, rows, place, folder.entries)
  siblings.forEach((row, index) => {
    row.posInSet = index + 1
    row.setSize = siblings.length
  })
  const notes: [boolean, TreeNote][] = [
    [folder.entries.length === 0 && !creating, 'empty'],
    [folder.truncated && !filter, 'truncated'],
  ]
  for (const [shown, value] of notes) if (shown) rows.push(note(value, dir, depth))
}

/** A folder's entries in order, each open folder followed by its own rows; the entry rows. */
function walkEntries(
  input: FlattenInput,
  rows: TreeRow[],
  { dir, depth, filter }: Place,
  entries: readonly FileEntry[],
): EntryRow[] {
  const { edit } = input
  const siblings: EntryRow[] = []
  for (const entry of entries) {
    const path = joinPath(dir, entry.name)
    if (filter && !filter.visible.has(path)) continue
    if (edit?.from === path) {
      rows.push({ key: `edit:${path}`, depth, edit })
      continue
    }
    const row = entryRow(input, { entry, path, depth, filter })
    rows.push(row)
    siblings.push(row)
    if (!row.open) continue
    const under = filter && !filter.showAllUnder.has(path) ? filter : null
    walk(input, rows, { dir: path, depth: depth + 1, filter: under })
  }
  return siblings
}

function entryRow(
  input: FlattenInput,
  at: { entry: FileEntry; path: string; depth: number; filter: TreeFilter | null },
): EntryRow {
  const { entry, path, depth, filter } = at
  const folder = ENTRY_KINDS[entry.kind].folder
  const open = folder && (input.expanded.has(path) || (filter?.expand.has(path) ?? false))
  return {
    key: `entry:${path}`,
    path,
    entry,
    depth,
    folder,
    open,
    filtering: filter !== null,
    posInSet: 0,
    setSize: 0,
  }
}
