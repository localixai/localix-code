/**
 * The folder's files, Localix Remote's tree (`flattenTree`, `TreeRow`, its notes and git marks)
 * fed from localixd: a folder is read (`files/list`) when it first opens, the changes come from
 * `git/status` and mark their files with a letter and their closed folders with a dot. A tap on
 * a folder opens or closes it; a tap on a file opens it (`pick`).
 */
import type { Request } from '@localix-code/runtime'
import { useCallback, useEffect, useState } from 'react'

import type { FileEntry, GitFile } from './kit/contracts.ts'
import type { FolderState } from './kit/entities/workspace-files/lib/tree-rows.ts'
import { flattenTree, isEntryRow } from './kit/entities/workspace-files/lib/tree-rows.ts'
import { TREE_CLASS } from './kit/entities/workspace-files/ui/tree-parts.tsx'
import type { ChangeMarks } from './kit/entities/workspace-git/lib/git-states.ts'
import { NO_MARKS, changeMarks } from './kit/entities/workspace-git/lib/git-states.ts'
import { TreeNoteRow, TreeRow } from './kit/widgets/workspace-files/tree/tree-row.tsx'

export interface FileTreeProps {
  readonly root: string
  readonly request: Request
  /** A file the person tapped, by its absolute path. */
  readonly pick: (path: string) => void
}

type Folders = Readonly<Record<string, FolderState | undefined>>

/** A `files/list` answer as a folder's state. */
export function folderOf(answer: unknown): FolderState {
  const read = (typeof answer === 'object' && answer !== null ? answer : {}) as {
    entries?: unknown
    truncated?: unknown
  }
  const entries = Array.isArray(read.entries) ? (read.entries as FileEntry[]) : []
  return { entries, truncated: read.truncated === true, failed: false }
}

/** A `git/status` answer's changed files; none when the folder is no repository. */
export function changedFiles(answer: unknown): readonly GitFile[] {
  const read = typeof answer === 'object' && answer !== null ? (answer as { files?: unknown }) : {}
  return Array.isArray(read.files) ? (read.files as GitFile[]) : []
}

function useTree(root: string, request: FileTreeProps['request']) {
  const [folders, setFolders] = useState<Folders>({})
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const [marks, setMarks] = useState<ChangeMarks>(NO_MARKS)
  const read = useCallback(
    (dir: string) => {
      setFolders((now) => ({ ...now, [dir]: undefined }))
      void request('_ai.localix/files/list', { root, path: dir })
        .then(folderOf)
        .catch((): FolderState => ({ entries: undefined, truncated: false, failed: true }))
        .then((state) => setFolders((now) => ({ ...now, [dir]: state })))
    },
    [root, request],
  )
  useEffect(() => {
    read('')
    void request('_ai.localix/git/status', { root })
      .then((answer) => setMarks(changeMarks(changedFiles(answer))))
      .catch(() => setMarks(NO_MARKS))
  }, [root, request, read])
  const toggle = (dir: string): void => {
    const known = folders[dir]
    if (!expanded.has(dir) && (known === undefined || known.failed)) read(dir)
    setExpanded((now) => {
      const next = new Set(now)
      if (next.has(dir)) next.delete(dir)
      else next.add(dir)
      return next
    })
  }
  return { folders, expanded, marks, toggle }
}

export function FileTree({ root, request, pick }: FileTreeProps) {
  const { folders, expanded, marks, toggle } = useTree(root, request)
  const rows = flattenTree({ folders, expanded, edit: null, filter: null })
  const base = root.endsWith('/') ? root : `${root}/`
  return (
    <div role="tree" aria-label="Files" className={`${TREE_CLASS} py-1`}>
      {rows.map((row) => {
        if (isEntryRow(row)) {
          return (
            <div
              key={row.key}
              onClick={() => (row.folder ? toggle(row.path) : pick(`${base}${row.path}`))}
            >
              <TreeRow
                row={row}
                selected={false}
                focused={false}
                active={false}
                change={marks.files.get(row.path)}
                changedInside={marks.folders.has(row.path)}
                filter=""
              />
            </div>
          )
        }
        return 'note' in row ? <TreeNoteRow key={row.key} row={row} /> : null
      })}
    </div>
  )
}
