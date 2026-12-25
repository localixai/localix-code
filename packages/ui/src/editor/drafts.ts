/**
 * The drafts of one project's files: each file opened to edit holds what the person typed, the
 * version of the disk it was opened from, and what the disk did since (`@localix-code/view/draft`
 * decides each step). A draft outlives its tab: closed with typed text it stays, so opening the
 * file again gives the text back (docs/windows.md); closed clean it goes, and opens from the disk.
 * One set per files port, so every view of the project shares it.
 */
import type { Draft, NoticeAction } from '@localix-code/view/draft'
import {
  diskChanged,
  diskGone,
  dirty,
  edited,
  keep,
  opened,
  refused,
  reload,
  saved,
  saving,
} from '@localix-code/view/draft'

import type { Stamp } from '@localix-code/contracts'

import { stillAs } from '../files/file-stamp.ts'
import type { FilesPort } from '../files/files-port.ts'

/** The disk's file as it was last read whole: the hash of its text, and the stamp it had then. */
interface Read {
  readonly hash: string
  readonly stamp?: Stamp | undefined
}

/** A file opened to edit: being read, with no text to edit (and why), or its draft; each told
 * apart by the field it alone has. */
export type DraftEntry =
  | { readonly loading: true }
  | { readonly note: string }
  | { readonly draft: Draft; readonly read?: Read }

const LOADING: DraftEntry = { loading: true }

/** The draft an entry holds, if it holds one. */
export const draftOf = (entry: DraftEntry | undefined): Draft | null =>
  entry !== undefined && 'draft' in entry ? entry.draft : null

const GONE_NOTE = 'This file was deleted or moved.'

/** Maximum number of clean (unsaved-free) file drafts held in memory per project. */
const MAX_CLEAN_DRAFTS = 16

function isEvictable(item: DraftEntry): boolean {
  if ('note' in item) return true
  const draft = draftOf(item)
  return draft !== null && !dirty(draft)
}

function trimCleanDrafts(next: Map<string, DraftEntry>, keepPath: string): void {
  let clean = 0
  for (const item of next.values()) {
    if (isEvictable(item)) clean += 1
  }
  if (clean <= MAX_CLEAN_DRAFTS) return
  for (const [key, item] of next) {
    if (clean <= MAX_CLEAN_DRAFTS) break
    if (key === keepPath) continue
    if (isEvictable(item)) {
      next.delete(key)
      clean -= 1
    }
  }
}

/** Whether the disk still holds the version the draft stands on, told without reading the file. */
async function unmoved(
  port: FilesPort,
  path: string,
  entry: DraftEntry | undefined,
): Promise<boolean> {
  if (entry === undefined || !('draft' in entry)) return false
  const { draft, read } = entry
  if (draft.gone || read === undefined || read.hash !== draft.hash) return false
  return stillAs(port, path, read.stamp)
}

function create(port: FilesPort) {
  let all: ReadonlyMap<string, DraftEntry> = new Map()
  const listeners = new Set<() => void>()
  const set = (path: string, entry: DraftEntry | null) => {
    const next = new Map(all)
    next.delete(path)
    if (entry !== null) next.set(path, entry)
    trimCleanDrafts(next, path)
    all = next
    for (const listener of listeners) listener()
  }
  const draftAt = (path: string): Draft | null => draftOf(all.get(path))
  const step = (path: string, how: (draft: Draft) => Draft) => {
    const entry = all.get(path)
    if (entry !== undefined && 'draft' in entry) set(path, { ...entry, draft: how(entry.draft) })
  }
  /** The disk's answer for a file opened already, as the draft takes it. */
  const reread = async (path: string) => {
    if (await unmoved(port, path, all.get(path))) return
    const read = await port.open(path)
    const draft = draftAt(path)
    if (draft === null) return
    if ('gone' in read) {
      if (!draft.gone) step(path, diskGone)
    } else if ('text' in read) {
      const same = read.hash === draft.hash
      set(path, { draft: same ? draft : diskChanged(draft, read.text, read.hash), read })
    }
  }
  const answers: Readonly<Record<NoticeAction, (path: string) => Promise<void> | void>> = {
    reload: (path) => step(path, reload),
    keep: (path) => step(path, keep),
    save: (path) => drafts.save(path),
    retry: (path) => drafts.save(path),
  }
  const drafts = {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    /** Every entry, a new map after each change: what a view subscribes to. */
    all: () => all,
    get: (path: string): DraftEntry | undefined => all.get(path),
    dirty: (path: string): boolean => {
      const draft = draftAt(path)
      return draft !== null && dirty(draft)
    },
    /** Reads the file unless it is open already; a draft kept from a closed tab comes back. */
    open: async (path: string): Promise<void> => {
      if (draftAt(path) !== null) return reread(path)
      set(path, LOADING)
      const read = await port.open(path)
      if (all.get(path) !== LOADING) return
      if ('text' in read) set(path, { draft: opened(read.text, read.hash), read })
      else set(path, { note: 'gone' in read ? GONE_NOTE : read.note })
    },
    type: (path: string, text: string) => step(path, (draft) => edited(draft, text)),
    save: async (path: string): Promise<void> => {
      const draft = draftAt(path)
      const out = draft === null ? null : saving(draft)
      if (out === null) return
      set(path, { draft: out.draft })
      const answer = await port.save(path, out.send.text, out.send.base)
      step(path, (now) => ('hash' in answer ? saved(now, answer.hash) : refused(now, answer)))
    },
    answer: (path: string, action: NoticeAction) => answers[action](path),
    /** Each open file read again: the project told a change. */
    refresh: async (): Promise<void> => {
      await Promise.all([...all.keys()].filter((path) => draftAt(path) !== null).map(reread))
    },
    /** Its tab closed: a clean draft goes, a typed one stays. */
    closed: (path: string) => {
      if (!drafts.dirty(path)) set(path, null)
    },
    /** An entry renamed: its drafts, and those of the files under a folder, go with it. */
    moved: (from: string, to: string) => {
      for (const [path, entry] of all) {
        if (path !== from && !path.startsWith(`${from}/`)) continue
        set(path, null)
        set(to + path.slice(from.length), entry)
      }
    },
  }
  return drafts
}

export type Drafts = ReturnType<typeof create>

const byPort = new WeakMap<FilesPort, Drafts>()

/** The drafts of the project `port` reaches: one set per port. */
export function draftsOf(port: FilesPort): Drafts {
  const known = byPort.get(port)
  if (known !== undefined) return known
  const made = create(port)
  byPort.set(port, made)
  return made
}
