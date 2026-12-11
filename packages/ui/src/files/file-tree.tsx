/**
 * A project's Files tree. It reads through the two readers its host gives (`list` a folder,
 * `changes` the Git changes), so it knows no daemon: the phone, the web and any host wire them to
 * localixd. A folder is read when it first opens; the changes mark their files with a letter and
 * their closed folders with a dot, and are read again when `changed` does. A press on a folder
 * opens or closes it; on a file it picks the file by its path in the project. An entry asked
 * to be shown (`reveal`) has its folders opened and its row scrolled into sight. Each folder read is
 * read again, quietly, when `changed` does. With `manage`, the person also makes, names and throws
 * away entries (`tree-manage.tsx`).
 */
import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { useHold } from '../lib/use-hold.ts'
import { changeMarks, NO_MARKS } from './git-states.ts'
import type { ChangeMarks } from './git-states.ts'
import type { GitFile } from './shapes.ts'
import type { TreeHands, TreeManage } from './tree-manage.tsx'
import { EntryMenu, TreeEditRow, TreeTools, useTreeHands } from './tree-manage.tsx'
import { TREE_CLASS, TreeNoteRow, TreeRow } from './tree-row.tsx'
import type { EntryRow, FolderState } from './tree-rows.ts'
import { flattenTree, isEntryRow } from './tree-rows.ts'

export interface FileTreeReaders {
  /** A folder of the project, by its path in it ('' for the project). */
  readonly list: (dir: string) => Promise<FolderState>
  /** The project's changed files; none outside a repository. */
  readonly changes: () => Promise<readonly GitFile[]>
}

export interface FileTreeProps extends FileTreeReaders {
  /** A file pressed, by its path in the project. */
  readonly pick: (path: string) => void
  /** The file open beside the tree, by its path in the project. */
  readonly chosen?: string | null
  /** Anything whose change means the files may have changed (a turn ended, a file saved). */
  readonly changed?: unknown
  /** Lets the person make, rename and trash entries; without it the tree only shows. */
  readonly manage?: TreeManage
  /** An entry to show: its folders opened and its row scrolled to; a new object shows it again. */
  readonly reveal?: { readonly path: string } | null
  readonly className?: string
}

type Folders = Readonly<Record<string, FolderState | undefined>>

const FAILED: FolderState = { entries: undefined, truncated: false, failed: true }

function useTree(readers: FileTreeReaders, changed: unknown) {
  const { list, changes } = readers
  const [folders, setFolders] = useState<Folders>({})
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const [marks, setMarks] = useState<ChangeMarks>(NO_MARKS)
  /** Reads `dir`; `quiet` keeps what it shows until the answer comes, with no Loading. */
  const read = useCallback(
    (dir: string, quiet = false) => {
      if (!quiet) setFolders((now) => ({ ...now, [dir]: undefined }))
      void list(dir)
        .catch(() => FAILED)
        .then((state) => setFolders((now) => ({ ...now, [dir]: state })))
    },
    [list],
  )
  useEffect(() => read(''), [read])
  useEffect(() => {
    void changes()
      .then((files) => setMarks(changeMarks(files)))
      .catch(() => setMarks(NO_MARKS))
  }, [changes, changed])
  // Every folder read so far, read again when the project tells a change: entries made, renamed
  // or thrown away by an agent, a terminal or this tree show where they are.
  const seen = useRef(folders)
  seen.current = folders
  useEffect(() => {
    for (const dir of Object.keys(seen.current)) read(dir, true)
  }, [changed, read])
  const toggle = (dir: string): void => {
    const now = folders[dir]
    if (!expanded.has(dir) && (now === undefined || now.failed)) read(dir)
    setExpanded((was) => {
      const next = new Set(was)
      if (next.has(dir)) next.delete(dir)
      else next.add(dir)
      return next
    })
  }
  const open = (dir: string): void => {
    if (dir === '' || expanded.has(dir)) return
    toggle(dir)
  }
  return { folders, expanded, marks, toggle, open, reread: (dir: string) => read(dir, true) }
}

/** Whether an event began in the row's own elements: the row's menu is drawn in the floating
 * layer, and React still carries its clicks and keys up through the row. */
const own = (event: { currentTarget: Element; target: EventTarget }): boolean =>
  event.target instanceof Node && event.currentTarget.contains(event.target)

function Entry(props: {
  readonly row: EntryRow
  readonly press: () => void
  readonly hands: TreeHands | null
  readonly selected: boolean
  readonly focused: boolean
  readonly marks: ChangeMarks
}) {
  const { row, hands, marks } = props
  const box = useRef<HTMLDivElement>(null)
  // A right click or a long press opens the row's menu, as its "…" does.
  const menu = () => box.current?.querySelector<HTMLButtonElement>('[data-entry-menu]')?.click()
  const hold = useHold(menu)
  return (
    <div
      ref={box}
      className="group/entry relative"
      onClick={(event) => (!own(event) || hold.held(event) ? undefined : props.press())}
      onContextMenu={(event) => {
        if (hands === null || !own(event)) return
        event.preventDefault()
        menu()
      }}
      onPointerDown={hold.onPointerDown}
      onPointerMove={hold.onPointerMove}
      onPointerUp={hold.onPointerUp}
      onPointerCancel={hold.onPointerCancel}
      onKeyDown={(event) => {
        if (!own(event)) return
        hands?.keys(event, row.path, row.folder)
        if (event.defaultPrevented || (event.key !== 'Enter' && event.key !== ' ')) return
        event.preventDefault()
        props.press()
      }}
    >
      <TreeRow
        row={row}
        selected={props.selected}
        focused={props.focused}
        change={marks.files.get(row.path)}
        changedInside={marks.folders.has(row.path)}
        trail={
          hands === null ? undefined : (
            <EntryMenu path={row.path} folder={row.folder} hands={hands} />
          )
        }
      />
    </div>
  )
}

/** The folders above `path` opened, and its row scrolled into sight once it is drawn. */
function useReveal(
  reveal: FileTreeProps['reveal'],
  open: (dir: string) => void,
  drawn: number,
): RefObject<HTMLDivElement | null> {
  const box = useRef<HTMLDivElement>(null)
  const opener = useRef(open)
  opener.current = open
  useEffect(() => {
    if (!reveal) return
    const parts = reveal.path.split('/')
    for (let at = 1; at < parts.length; at += 1) opener.current(parts.slice(0, at).join('/'))
  }, [reveal])
  useEffect(() => {
    if (!reveal) return
    const rows = box.current?.querySelectorAll<HTMLElement>('[data-tree-path]') ?? []
    const row = Array.from(rows).find((one) => one.dataset['treePath'] === reveal.path)
    row?.scrollIntoView({ block: 'nearest' })
  }, [reveal, drawn])
  return box
}

export function FileTree(props: FileTreeProps) {
  const { pick, chosen = null, changed, className } = props
  const tree = useTree(props, changed)
  const { folders, expanded, marks, toggle } = tree
  const hands = useTreeHands(props.manage, { open: tree.open, reread: tree.reread, pick })
  const rows = flattenTree({ folders, expanded, edit: hands?.edit ?? null, filter: null })
  const box = useReveal(props.reveal, tree.open, rows.length)
  const first = rows.find(isEntryRow)?.key
  return (
    <div className="flex flex-col">
      {hands === null ? null : <TreeTools hands={hands} />}
      {hands?.error ? (
        <p role="alert" className="mx-2 truncate text-xs text-destructive" title={hands.error}>
          {hands.error}
        </p>
      ) : null}
      <div
        ref={box}
        role="tree"
        aria-label="Files"
        className={[TREE_CLASS, 'py-1', className].filter(Boolean).join(' ')}
      >
        {rows.map((row) => {
          if (isEntryRow(row)) {
            return (
              <Entry
                key={row.key}
                row={row}
                press={() => (row.folder ? toggle(row.path) : pick(row.path))}
                hands={hands}
                selected={!row.folder && row.path === chosen}
                focused={row.key === first}
                marks={marks}
              />
            )
          }
          if ('note' in row) return <TreeNoteRow key={row.key} row={row} />
          return hands === null ? null : <TreeEditRow key={row.key} row={row} hands={hands} />
        })}
      </div>
    </div>
  )
}
