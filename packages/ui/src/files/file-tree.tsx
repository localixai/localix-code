/**
 * A project's Files tree. It reads through the two readers its host gives (`list` a folder,
 * `changes` the Git changes), so it knows no daemon: the phone, the web and any host wire them to
 * localixd. A folder is read when it first opens; the changes mark their files with a letter and
 * their closed folders with a dot, and are read again when `changed` does. A press on a folder
 * opens or closes it; on a file it picks the file by its path in the project. An entry asked
 * to be shown (`reveal`) has its folders opened and its row scrolled into sight. Each folder read is
 * read again, quietly, when `changed` does. The keyboard walks its rows (`tree-keys.ts`). With
 * `manage`, the person also makes, names and throws away entries (`tree-manage.tsx`), drags
 * entries, and drops into a folder what is dragged there (`tree-drop.tsx`): the project's own
 * entries moved, files from the computer written.
 */
import type { KeyboardEvent, RefObject } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { LruMap } from '../lib/lru.ts'
import { changeMarks, NO_MARKS } from './git-states.ts'
import type { ChangeMarks } from './git-states.ts'
import type { GitFile } from './shapes.ts'
import type { TreeManage } from './tree-manage.tsx'
import { TreeEditRow, TreeTools, useTreeHands } from './tree-manage.tsx'
import { TREE_CLASS, TreeNoteRow } from './tree-row.tsx'
import { treeFilter } from './tree-filter.ts'
import type { EntryDrag } from './tree-entry.tsx'
import { Entry } from './tree-entry.tsx'
import { useTreeDrop } from './tree-drop.tsx'
import { within } from '../drag/rules.ts'
import { useTreeKeys } from './tree-keys.ts'
import { edgeScroll, useDropTarget } from '../drag/use-drag.ts'
import type { EntryRow, FolderState, TreeRow as RowModel } from './tree-rows.ts'
import { flattenTree, isEntryRow } from './tree-rows.ts'
import type { PressKeys } from './tree-pick.ts'
import { choosingOnly, draggedPaths, NO_PICK, pressed } from './tree-pick.ts'
import type { Started } from '../drag/use-drag.ts'

export interface FileTreeReaders {
  /** A folder of the project, by its path in it ('' for the project). */
  readonly list: (dir: string) => Promise<FolderState>
  /** The project's changed files; none outside a repository. */
  readonly changes: () => Promise<readonly GitFile[]>
}

export interface FileTreeProps extends FileTreeReaders {
  /** The project's name, over the tree. */
  readonly project?: string
  /** What the open folders are kept under while the page lives (`keyIn`); without it they go with
   *  the tree. */
  readonly memory?: string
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
  /** Typed to narrow the tree: the entries read so far whose name holds it (`tree-filter.ts`). */
  readonly filter?: string
  /** A folder pressed is chosen too (a folder picker): it opens and `chosen` marks it. */
  readonly pickFolder?: (path: string) => void
  /** What the tree is, for assistive tools; Files by default. */
  readonly label?: string
}

type Folders = Readonly<Record<string, FolderState | undefined>>

const FAILED: FolderState = { entries: undefined, truncated: false, failed: true }
/** Remembers expanded folders per tree (`memory`) across switches in a bounded LRU. */
const expandedByProject = new LruMap<string, ReadonlySet<string>>(6)

function useTree(memory: string | undefined, readers: FileTreeReaders, changed: unknown) {
  const key = memory ?? ''
  const { list, changes } = readers
  const [folders, setFolders] = useState<Folders>({})
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => (key ? expandedByProject.get(key) : undefined) ?? new Set(),
  )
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
  useEffect(() => {
    read('')
    const remembered = key ? expandedByProject.get(key) : undefined
    if (remembered) {
      for (const dir of remembered) read(dir, true)
    }
  }, [read, key])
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
  const names = (dir: string): ReadonlySet<string> =>
    new Set((folders[dir]?.entries ?? []).map((entry) => entry.name))
  return { folders, expanded, marks, toggle, open, names, reread: (dir: string) => read(dir, true) }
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

/** The folder a drag is over, cleared whenever a drag ends anywhere. */
function useDropHover(): [string | null, (dir: string | null) => void] {
  const [hovered, setHovered] = useState<string | null>(null)
  useEffect(() => {
    const clear = () => setHovered(null)
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear)
    return () => {
      window.removeEventListener('dragend', clear)
      window.removeEventListener('drop', clear)
    }
  }, [])
  return [hovered, setHovered]
}

/** The line over the tree: what a drop did, with Undo, or why it did not. */
function DropNote(props: { readonly text: string; readonly undo?: (() => void) | undefined }) {
  return (
    <p role="status" className="lx-tree-note">
      <span className="truncate" title={props.text}>
        {props.text}
      </span>
      {props.undo ? (
        <button type="button" className="lx-tree-note-undo" onClick={props.undo}>
          Undo
        </button>
      ) : null}
    </p>
  )
}

/**
 * The entries chosen in the tree (`tree-pick.ts`): a press with ⌘ or ⇧ only changes the choice,
 * a plain one also opens what it pressed; and what a drag of a row carries.
 */
function useTreePick(rows: readonly RowModel[], root: string) {
  const [pick, setPick] = useState(NO_PICK)
  const shown = rows.filter(isEntryRow)
  const press = (row: EntryRow, keys: PressKeys, open: () => void) => {
    setPick((now) =>
      pressed(
        now,
        row.path,
        keys,
        shown.map((one) => one.path),
      ),
    )
    if (!choosingOnly(keys)) open()
  }
  const take = (path: string): Started => {
    const paths = draggedPaths(pick, path)
    const taken = shown.filter((one) => paths.includes(one.path))
    return {
      payload: { entries: taken.map((one) => ({ root, path: one.path, folder: one.folder })) },
      names: taken.map((one) => one.entry.name),
      folder: taken.length === 1 && taken[0]?.folder === true,
    }
  }
  const many = pick.chosen.size > 1
  return { press, take, chosen: (path: string) => many && pick.chosen.has(path) }
}

/** An entry's part in a drag: what it carries, its folder's rule, and whether it is marked. */
function entryDrag(
  row: { readonly path: string; readonly folder: boolean },
  hovered: string | null,
  hands: Pick<EntryDrag, 'rule' | 'hover' | 'take'>,
): EntryDrag {
  const inFolder = hovered !== null && hovered !== ''
  return {
    ...hands,
    target: inFolder && row.folder && row.path === hovered,
    inside: inFolder && row.path !== hovered && within(row.path, hovered),
  }
}

/** What a plain press on a row does: a file opens; a folder opens or closes, and is chosen where
 *  the tree chooses folders. */
const opener =
  (
    row: EntryRow,
    toggle: (dir: string) => void,
    open: (path: string) => void,
    pickFolder: ((path: string) => void) | undefined,
  ) =>
  () => {
    if (!row.folder) return open(row.path)
    toggle(row.path)
    pickFolder?.(row.path)
  }

export function FileTree(props: FileTreeProps) {
  const { pick: open, chosen = null, changed, className } = props
  const tree = useTree(props.memory, props, changed)
  const { folders, expanded, marks, toggle } = tree
  const hands = useTreeHands(props.manage, { open: tree.open, reread: tree.reread, pick: open })
  const drop = useTreeDrop(props.manage, { names: tree.names, reread: tree.reread })
  const [hovered, hover] = useDropHover()
  const query = props.filter ?? ''
  const edit = hands?.edit ?? null
  const filter = useMemo(() => treeFilter(folders, query), [folders, query])
  const rows = useMemo(
    () => flattenTree({ folders, expanded, edit, filter }),
    [folders, expanded, edit, filter],
  )
  const box = useReveal(props.reveal, tree.open, rows.length)
  const root = props.manage?.files.root ?? ''
  const pick = useTreePick(rows, root)
  const rule = (dir: string) =>
    drop?.rule(dir, () => tree.open(dir)) ?? { takes: () => null, drop: () => undefined }
  const whole = useDropTarget(rule(''))
  const walk = useTreeKeys(rows, box, toggle)
  const keys = (event: KeyboardEvent<HTMLElement>) => {
    walk.onKeyDown(event)
    const undo = drop?.undo ?? null
    if (event.key !== 'z' || !(event.metaKey || event.ctrlKey) || event.shiftKey) return
    if (undo === null) return
    event.preventDefault()
    undo()
  }
  return (
    <div className="flex flex-col">
      {hands === null ? null : <TreeTools hands={hands} project={props.project} />}
      {drop?.line ? <DropNote text={drop.line.text} undo={drop.line.undo} /> : null}
      <div
        ref={box}
        role="tree"
        aria-label={props.label ?? 'Files'}
        className={[TREE_CLASS, whole.over !== null && hovered === '' && 'lx-drop-into', className]
          .filter(Boolean)
          .join(' ')}
        {...whole.props}
        onDragEnter={(event) => {
          whole.props.onDragEnter(event)
          if (event.defaultPrevented) hover('')
        }}
        onDragOverCapture={edgeScroll}
        onKeyDown={keys}
        onFocus={walk.onFocus}
        onBlur={walk.onBlur}
      >
        {rows.map((row) => {
          if (isEntryRow(row)) {
            return (
              <Entry
                key={row.key}
                row={row}
                press={(how) => pick.press(row, how, opener(row, toggle, open, props.pickFolder))}
                hands={hands}
                selected={
                  pick.chosen(row.path) ||
                  (row.path === chosen && (!row.folder || props.pickFolder !== undefined))
                }
                focused={row.path === walk.stop}
                marks={marks}
                drag={
                  drop === null ? null : entryDrag(row, hovered, { rule, hover, take: pick.take })
                }
              />
            )
          }
          if ('note' in row) return <TreeNoteRow key={row.key} row={row} />
          return hands === null ? null : <TreeEditRow key={row.key} row={row} hands={hands} />
        })}
      </div>
      {drop?.dialog}
    </div>
  )
}
