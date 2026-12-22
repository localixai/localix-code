/**
 * A row of the Files tree: its guides, the chevron of a folder, the icon (the host's icon theme,
 * else vscode-icons), the name, and the Git mark on the right (the change's letter, or a dot on a
 * closed folder that holds one). A note row says a folder is loading, empty, unreadable or cut
 * short. Rows are 24px under a mouse and 44px under a finger (`files.css`, `--tree-row`).
 */
import type { ReactNode } from 'react'
import { memo } from 'react'

import { SkeletonBar } from '../controls/skeleton.tsx'
import { FileIcon } from '../controls/file-icon.tsx'
import { Icon } from '../icons/icon.tsx'
import { ROW } from '../kit/classes.ts'
import { cn } from '../kit/cn.ts'
import { CHEVRON_TURN } from '../kit/motion.ts'
import { gitStateLook } from './git-states.ts'
import type { GitState } from './shapes.ts'
import type { EntryRow, NoteRow, TreeNote } from './tree-rows.ts'
import { MachineWait } from '../home/machine-wait.tsx'

const INDENT = 12
const BASE = 8
const CHEVRON = 18
/** Cap visual nesting so deep hierarchies keep comfortable room for filenames on narrow screens. */
const MAX_GUIDES = 6
const EXTRA_STEP = 4

/** The tree's own class: its row height and guides (`files.css`). */
export const TREE_CLASS = 'files-tree'

/** Where a row's own parts start: past its guides, and past the chevron's place where it draws none
 *  (a file, a note, a name being written). */
export function rowIndent(depth: number, file: boolean): number {
  const guides = Math.min(depth, MAX_GUIDES)
  const extra = Math.max(depth - MAX_GUIDES, 0)
  return guides * INDENT + extra * EXTRA_STEP + BASE + (file ? CHEVRON : 0)
}

function Guides({ depth }: { readonly depth: number }) {
  const shown = Math.min(depth, MAX_GUIDES)
  if (shown === 0) return null
  return (
    <>
      {Array.from({ length: shown }, (_, level) => (
        <span
          key={level}
          aria-hidden="true"
          className="tree-guide"
          style={{ left: level * INDENT + BASE + 7 }}
        />
      ))}
    </>
  )
}

const MARK_SLOT = 'ml-auto flex w-3.5 shrink-0 items-center justify-center'

function ChangeMark({
  state,
  dot,
}: {
  readonly state: GitState | undefined
  readonly dot: boolean
}) {
  if (state) {
    const look = gitStateLook(state)
    return (
      <span className={cn(MARK_SLOT, 'lx-tree-letter', look.tone)} title={state}>
        {look.letter}
        <span className="sr-only">{state}</span>
      </span>
    )
  }
  if (!dot) return null
  return (
    <span className={MARK_SLOT} title="Changes inside">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-warning/80" />
      <span className="sr-only">Changes inside</span>
    </span>
  )
}

function rowClass(selected: boolean): string {
  return cn(
    'lx-tree-row',
    ROW.base,
    selected ? cn(ROW.chosen, 'font-medium') : cn(ROW.hover, ROW.within),
  )
}

export interface TreeRowProps {
  readonly row: EntryRow
  /** The file open beside the tree. */
  readonly selected: boolean
  /** The row the keyboard is on: the one in the tab order. */
  readonly focused: boolean
  readonly change: GitState | undefined
  readonly changedInside: boolean
  /** The row's menu button: it takes the change mark's place where the row is pointed at, the
   * keyboard is in it, or its menu is open; a touch opens it with a long press. */
  readonly trail?: ReactNode
}

function RowLabel({ row }: { readonly row: EntryRow }) {
  const { segments, entry, path } = row
  if (!segments || segments.length <= 1) {
    return (
      <span className="truncate" title={path}>
        {entry.name}
      </span>
    )
  }
  return (
    <span className="truncate" title={path}>
      {segments.map((segment, index) => (
        <span key={`${index}:${segment}`}>
          {index > 0 ? <span className="lx-tree-sep">/</span> : null}
          {segment}
        </span>
      ))}
    </span>
  )
}

export const TreeRow = memo(function TreeRow(props: TreeRowProps) {
  const { row, selected, focused, change, changedInside, trail } = props
  const { depth, open, folder } = row
  return (
    <div
      role="treeitem"
      data-tree-row
      data-tree-path={row.path}
      aria-level={depth + 1}
      aria-posinset={row.posInSet}
      aria-setsize={row.setSize}
      aria-selected={selected}
      aria-expanded={folder ? open : undefined}
      tabIndex={focused ? 0 : -1}
      className={rowClass(selected)}
      style={{ paddingLeft: rowIndent(depth, !folder) }}
    >
      <Guides depth={depth} />
      {folder ? (
        <span aria-hidden="true" className={cn('lx-tree-turn', CHEVRON_TURN, open && 'rotate-90')}>
          <Icon name="chevron-right" size={14} />
        </span>
      ) : null}
      <FileIcon path={row.path} folder={folder} open={open} size={16} />
      <RowLabel row={row} />
      {trail === undefined ? (
        <ChangeMark state={change} dot={folder && changedInside && !open} />
      ) : (
        <span className="group/trail ml-auto flex shrink-0 items-center">
          <span className="flex group-focus-within/entry:hidden pointer-fine:group-hover/entry:hidden group-has-[[aria-expanded=true]]/trail:hidden">
            <ChangeMark state={change} dot={folder && changedInside && !open} />
          </span>
          <span className="hidden group-focus-within/entry:flex pointer-fine:group-hover/entry:flex group-has-[[aria-expanded=true]]/trail:flex">
            {trail}
          </span>
        </span>
      )}
    </div>
  )
})

const NOTES: { readonly [N in TreeNote]: { readonly label: string; readonly busy: boolean } } = {
  empty: { label: 'Empty folder', busy: false },
  loading: { label: 'Loading', busy: true },
  failed: { label: 'This folder could not be read', busy: false },
  truncated: { label: 'Not every file is shown', busy: false },
}

export function TreeNoteRow({ row }: { readonly row: NoteRow }) {
  const view = NOTES[row.note]
  return (
    <div
      data-tree-row
      aria-hidden={view.busy ? undefined : true}
      className="lx-tree-row"
      data-aside
      style={{ paddingLeft: rowIndent(row.depth, true) }}
    >
      <Guides depth={row.depth} />
      {view.busy ? (
        <>
          <MachineWait say="nothing">
            <SkeletonBar width="5rem" height={8} />
          </MachineWait>
          <span className="sr-only">{view.label}</span>
        </>
      ) : (
        view.label
      )}
    </div>
  )
}
