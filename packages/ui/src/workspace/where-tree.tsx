/**
 * The folders of a computer in the sheet of where the person works (`where-folder.tsx`): the
 * Files tree itself (`FileTree`, its glyphs and rows), rooted where the host's walk starts (the
 * person's home), as a folder picker. A press on a folder opens it in place and chooses it; the
 * page's foot then offers to open the folder chosen as a project. Files are shown so a project's folder is
 * known by what it holds; a press on one does nothing. Hidden entries and the folders nobody opens
 * as a project are left out by the host (`FolderWay.list`). The field over the page narrows the
 * tree to what was read so far.
 */
import { useMemo } from 'react'

import { FileTree } from '../files/file-tree.tsx'
import type { FolderState } from '../files/tree-rows.ts'
import { keyIn } from '../lib/project-key.ts'
import type { FolderWay } from './crumbs-props.ts'

/** No Git marks in a folder picker. */
const NO_CHANGES = () => Promise.resolve([])

/** A file pressed: nothing to do with it here. */
const NOTHING = (): void => undefined

/** The absolute path of `dir`, a path in the tree under `start` ('' for `start` itself). */
export function underStart(start: string, dir: string): string {
  if (dir === '') return start
  const base = start.replace(/[\\/]+$/, '')
  return `${base}/${dir}`
}

export function WhereTree(props: {
  readonly way: FolderWay
  readonly query: string
  /** The folder chosen, by its path in the tree; null for none. */
  readonly chosen: string | null
  readonly choose: (dir: string) => void
}) {
  const { way } = props
  const { start, list } = way
  const readers = useMemo(
    () => ({
      list: (dir: string): Promise<FolderState> => list(underStart(start, dir)),
      changes: NO_CHANGES,
    }),
    [list, start],
  )
  return (
    <div className="lx-where-tree">
      {way.note ? <p className="lx-places-none">{way.note}</p> : null}
      <FileTree
        {...readers}
        memory={keyIn(list, start)}
        label="Folders"
        pick={NOTHING}
        pickFolder={props.choose}
        chosen={props.chosen}
        filter={props.query}
      />
    </div>
  )
}
