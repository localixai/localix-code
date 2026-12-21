/**
 * Open Folder…, the same from wherever it is asked (the window with no project, the crumbs, ⌘O):
 * the ui's one dialog in the middle of the window (TERM-124), never a popover by the control. In
 * it, the path it stands in, each step a press that climbs there; a search over the folders read
 * so far; the machine's folders as the Files tree draws them (`FileTree`: folders open in place,
 * the match lit), a press choosing one; and the chosen folder said at the foot, opened with Open
 * or Return. The host chooses how a path is read (`read`, `steps`, `name`).
 */
import { useCallback, useState } from 'react'
import type { ReactNode } from 'react'

import { Dialog } from '../controls/dialog.tsx'
import { FileTree } from '../files/file-tree.tsx'
import type { FolderState } from '../files/tree-rows.ts'
import { homePath } from '../lib/paths.ts'
import { FolderSteps } from './folder-steps.tsx'
import type { WalkFolder } from './folder-steps.tsx'
import { SearchField } from '../controls/fields.tsx'

/** What the host gives a folder browser: where it starts, how a folder's folders are read, the
 *  steps of a path and a folder's name, and what a chosen folder does. */
export interface FolderWalkProps {
  readonly start: string
  readonly read: (path: string) => Promise<readonly WalkFolder[]>
  readonly steps: (path: string) => readonly WalkFolder[]
  readonly name: (path: string) => string
  readonly choose: (path: string) => void
  /** Said under the title, when its start is not the person's own (no home known). */
  readonly note?: string | undefined
}

/** A folder under `root`, by its path in the tree ('' for the root itself). */
const under = (root: string, dir: string): string =>
  dir === '' ? root : root.endsWith('/') ? `${root}${dir}` : `${root}/${dir}`

const NO_CHANGES = () => Promise.resolve([])

/** The search over the folders read so far; Escape clears it before it closes the dialog. */
function FolderSearch(props: { readonly query: string; readonly set: (query: string) => void }) {
  const { query, set } = props
  return <SearchField query={query} set={set} label="Search folders" />
}

function FolderDialog(props: FolderWalkProps & { readonly close: () => void; where: string }) {
  const { read } = props
  const [root, setRoot] = useState(props.start)
  const [query, setQuery] = useState('')
  const [chosen, choose] = useState<string | null>(null)
  const list = useCallback(
    async (dir: string): Promise<FolderState> => {
      try {
        const folders = await read(under(root, dir))
        const entries = folders.map((folder) => ({ name: folder.name, kind: 'dir' }))
        return { entries, truncated: false, failed: false }
      } catch {
        return { entries: undefined, truncated: false, failed: true }
      }
    },
    [read, root],
  )
  const climb = (path: string) => {
    setRoot(path)
    choose(null)
  }
  const path = chosen === null ? (root === '' ? null : root) : under(root, chosen)
  return (
    <Dialog
      open
      tone="neutral"
      icon="folder"
      title="Open Folder"
      detail={props.note ?? `On ${props.where}`}
      yes="Open"
      off={path === null}
      body={
        <div className="lx-folder-pick">
          <FolderSteps steps={props.steps(root)} at={root} climb={climb} />
          <FolderSearch query={query} set={setQuery} />
          <div className="lx-folder-tree">
            <FileTree
              key={root}
              list={list}
              changes={NO_CHANGES}
              pick={() => undefined}
              pickFolder={choose}
              chosen={chosen}
              filter={query}
              label="Folders"
            />
          </div>
          <p className="lx-folder-chosen" title={path ?? undefined}>
            {path === null ? 'Choose a folder to open.' : homePath(path)}
          </p>
        </div>
      }
      onYes={() => {
        if (path !== null) props.choose(path)
        props.close()
      }}
      onClose={props.close}
    />
  )
}

export function FolderPicker(
  props: FolderWalkProps & {
    readonly open: boolean
    readonly close: () => void
    /** The machine whose folders these are, as the dialog says it. */
    readonly where: string
    /** What it stands beside in the window (the crumbs), drawn as they are. */
    readonly children: ReactNode
  },
) {
  return (
    <>
      {props.children}
      {props.open ? <FolderDialog {...props} /> : null}
    </>
  )
}
