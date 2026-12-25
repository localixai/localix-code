/**
 * The folders a Files tree has read and has open, and the marks of its changed files. A folder is
 * read when it first opens. A change of the project reads again only the folders it moved
 * (`project-moves.ts`), quietly and drawn at once; one that is closed waits until it is opened, or
 * until a filter looks through every folder read.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { LruMap } from '../lib/lru.ts'
import type { GitFile } from './shapes.ts'
import type { ChangeMarks } from './git-states.ts'
import { changeMarks, NO_MARKS } from './git-states.ts'
import type { ProjectMoves } from './project-moves.ts'
import { movedOf, STILL } from './project-moves.ts'
import type { FolderState } from './tree-rows.ts'

export interface FileTreeReaders {
  /** A folder of the project, by its path in it ('' for the project). */
  readonly list: (dir: string) => Promise<FolderState>
  /** The project's changed files; none outside a repository. */
  readonly changes: () => Promise<readonly GitFile[]>
}

type Folders = Readonly<Record<string, FolderState | undefined>>

const FAILED: FolderState = { entries: undefined, truncated: false, failed: true }
/** Remembers expanded folders per tree (`memory`) across switches in a bounded LRU. */
const expandedByProject = new LruMap<string, ReadonlySet<string>>(6)

/** Whether the rows of `dir` are drawn: it is open, and so is every folder above it. */
const inSight = (dir: string, expanded: ReadonlySet<string>): boolean =>
  dir === '' ||
  dir.split('/').every((_, at, parts) => expanded.has(parts.slice(0, at + 1).join('/')))

/** Reads folders, several drawn at once; an answer never lands over a later one's. */
function useFolderReads(list: FileTreeReaders['list']) {
  const [folders, setFolders] = useState<Folders>({})
  const asked = useRef(0)
  const shown = useRef(new Map<string, number>())
  const read = useCallback(
    (dirs: readonly string[]) => {
      const ask = (asked.current += 1)
      const each = dirs.map(async (dir) => [dir, await list(dir).catch(() => FAILED)] as const)
      void Promise.all(each).then((answers) => {
        const fresh = answers.filter(([dir]) => (shown.current.get(dir) ?? 0) < ask)
        for (const [dir] of fresh) shown.current.set(dir, ask)
        setFolders((now) => ({ ...now, ...Object.fromEntries(fresh) }))
      })
    },
    [list],
  )
  const wait = useCallback((dir: string) => setFolders((now) => ({ ...now, [dir]: undefined })), [])
  return { folders, read, wait }
}

/** The tree's folders over `readers`; `query` is the filter typed over them. */
export function useTreeFolders(
  readers: FileTreeReaders,
  at: {
    readonly memory: string | undefined
    readonly moves: ProjectMoves | undefined
    readonly query: string
  },
) {
  const key = at.memory ?? ''
  const moves = at.moves ?? STILL
  const filtering = at.query !== ''
  const { list, changes } = readers
  const { folders, read, wait } = useFolderReads(list)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => (key ? expandedByProject.get(key) : undefined) ?? new Set(),
  )
  const [marks, setMarks] = useState<ChangeMarks>(NO_MARKS)
  const seen = useRef(folders)
  seen.current = folders
  /** The folders that moved since they were read, and the last change looked through for them. */
  const stale = useRef(new Set<string>())
  const heard = useRef(moves.at)
  useEffect(() => {
    // Other readers than before: what was read through those is all to be read again.
    stale.current = new Set(Object.keys(seen.current))
    const remembered = [...((key ? expandedByProject.get(key) : undefined) ?? [])]
    // Known from the asking on, so that a change told before the answer reads them again.
    for (const dir of ['', ...remembered]) {
      stale.current.delete(dir)
      wait(dir)
    }
    read([''])
    if (remembered.length > 0) read(remembered)
  }, [read, wait, key])
  useEffect(() => {
    void changes()
      .then((files) => setMarks(changeMarks(files)))
      .catch(() => setMarks(NO_MARKS))
  }, [changes, moves])
  // Entries made, renamed or thrown away by an agent, a terminal or this tree show where they are.
  useEffect(() => {
    const known = Object.keys(seen.current)
    for (const dir of movedOf(moves, heard.current, known)) stale.current.add(dir)
    heard.current = moves.at
    const now = [...stale.current].filter((dir) => filtering || inSight(dir, expanded))
    for (const dir of now) stale.current.delete(dir)
    if (now.length > 0) read(now)
  }, [moves, expanded, filtering, read])
  const toggle = (dir: string): void => {
    const now = folders[dir]
    if (!expanded.has(dir) && (now === undefined || now.failed)) {
      stale.current.delete(dir)
      wait(dir)
      read([dir])
    }
    setExpanded((was) => {
      const next = new Set(was)
      if (next.has(dir)) {
        next.delete(dir)
      } else {
        next.add(dir)
      }
      if (key) expandedByProject.set(key, next)
      return next
    })
  }
  const open = (dir: string): void => {
    if (dir === '' || expanded.has(dir)) return
    toggle(dir)
  }
  const reread = (dir: string): void => {
    stale.current.delete(dir)
    read([dir])
  }
  /** The names in `dir`; none where they are not known to stand, and the daemon then decides. */
  const names = (dir: string): ReadonlySet<string> =>
    new Set(stale.current.has(dir) ? [] : folders[dir]?.entries?.map((entry) => entry.name))
  return { folders, expanded, marks, toggle, open, names, reread }
}
