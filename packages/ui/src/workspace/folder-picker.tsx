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
import { Icon } from '../icons/icon.tsx'
import { FolderSteps } from './folder-steps.tsx'
import type { FolderWalkProps } from './folder-walk.tsx'

/** A folder under `root`, by its path in the tree ('' for the root itself). */
const under = (root: string, dir: string): string =>
  dir === '' ? root : root.endsWith('/') ? `${root}${dir}` : `${root}/${dir}`

const NO_CHANGES = () => Promise.resolve([])

/** The search over the folders read so far; Escape clears it before it closes the dialog. */
function FolderSearch(props: { readonly query: string; readonly set: (query: string) => void }) {
  const { query, set } = props
  return (
    <label className="lx-search">
      <Icon name="search" />
      <input
        type="search"
        value={query}
        placeholder="Search folders"
        aria-label="Search folders"
        spellCheck={false}
        onChange={(event) => set(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && query) {
            event.stopPropagation()
            set('')
          }
        }}
      />
    </label>
  )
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
  const path = chosen === null ? null : under(root, chosen)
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
            {path === null ? 'Choose a folder to open.' : path}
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
