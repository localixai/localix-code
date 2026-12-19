/**
 * The Git view's changes as one tree with one Tab stop: groups, folders and files, keys and row
 * actions. A mouse finds a row's actions at its end as it points at it; a finger, which has no
 * hover, gets ⋯ on each row and a long press, both opening the row's sheet (`row-sheet.tsx`).
 */
import {
  memo,
  useEffect,
  type CSSProperties,
  type ReactNode,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'
import { Glyph } from './git-glyphs.tsx'
import { LETTERS, basename, spoken, byKind, isFile, type Row } from '@localix-code/view/git'
import { actions, erased, spaced, type Action, type Ask } from './row-actions.ts'
import { useRowSheet } from './row-sheet.tsx'
import { useCoarse } from '../lib/screen.ts'
import { useDragSource } from '../drag/use-drag.ts'

export type { Ask } from './row-actions.ts'

/** The letters of a file gone from the work tree: its name is struck through. */
const GONE: ReadonlySet<string> = new Set(['D'])

const rowId = (at: number) => `git-row-${at}`

const Counts = ({ added, removed }: { added: number | null; removed: number | null }) =>
  added === null && removed === null ? null : (
    <span className="gr-count" aria-hidden="true">{`+${added ?? 0} −${removed ?? 0}`}</span>
  )

export type Picture = (
  name: string | null,
  path: string,
  folder: boolean,
  open: boolean,
) => ReactNode
function rowParts(row: Row, picture: Picture, list: boolean) {
  return byKind<{
    icon: ReactNode
    label: string
    gone?: boolean
    count?: ReactNode
    dir?: string
  }>(row, {
    group: (item) => ({
      icon: null,
      label: item.title,
      count: (
        <span className="gr-count" aria-hidden="true">
          {item.count}
        </span>
      ),
    }),
    folder: (item) => ({
      icon: picture(item.open ? 'folder-open' : 'folder', item.path, true, item.open),
      label: item.label,
    }),
    file: ({ entry, folder }) => ({
      icon: picture(entry.picture, entry.path, false, false),
      label: basename(entry.path),
      gone: GONE.has(entry.status),
      count: <Counts added={entry.added} removed={entry.removed} />,
      dir: list ? (folder ?? '') : '',
    }),
  })
}
/** A row's actions: under a mouse its buttons at its end, under a finger ⋯ for its sheet. */
function RowActions(props: {
  readonly own: readonly Action[]
  readonly finger: boolean
  readonly busy: boolean
  readonly label: string
}) {
  if (props.finger)
    return (
      <button
        type="button"
        className="btn plain ico gr-sheet"
        tabIndex={-1}
        data-sheet=""
        aria-label={`Actions for ${props.label}`}
        aria-haspopup="menu"
      >
        <Glyph name="more" />
      </button>
    )
  return (
    <span className="gr-acts">
      {props.own.map(({ ask, name, glyph }) => (
        <button
          key={ask}
          type="button"
          className="btn plain ico"
          tabIndex={-1}
          data-ask={ask}
          disabled={props.busy && ask !== 'open'}
          aria-label={name}
          title={name}
        >
          <Glyph name={glyph} />
        </button>
      ))}
    </span>
  )
}

const TreeRow = memo(function TreeRow({
  row,
  at,
  picked,
  list,
  busy,
  picture,
  finger,
  drags,
}: {
  row: Row
  at: number
  picked: boolean
  list: boolean
  busy: boolean
  picture: Picture
  finger: boolean
  /** The tree knows the project's folder: a file's row drags as that file. */
  drags: boolean
}) {
  const { icon, label, gone, count, dir } = rowParts(row, picture, list)
  const own = actions(row)
  return (
    <div
      id={rowId(at)}
      className={`gr gr-${row.kind}`}
      role="treeitem"
      aria-level={row.depth}
      aria-expanded={isFile(row) ? undefined : row.open}
      aria-selected={picked}
      aria-label={spoken(row)}
      data-key={row.key}
      data-pick={picked ? '' : undefined}
      draggable={(drags && isFile(row)) || undefined}
      // Its depth, which the sheet indents by (`git.css`): a step per level, a finger's wider.
      style={{ '--gr-depth': row.depth - 1 } as CSSProperties}
    >
      <span className="ch">{!isFile(row) && <Glyph name="down" />}</span>
      {icon && <span className="fi">{icon}</span>}
      <span className={icon ? 'gr-name' : 'gr-title gr-name'} data-gone={gone ? '' : undefined}>
        {label}
      </span>
      {dir && (
        <span className="gr-dir">
          <span dir="ltr">{dir}</span>
        </span>
      )}
      <span className="gr-end">{count}</span>
      {own.length > 0 && <RowActions own={own} finger={finger} busy={busy} label={label} />}
      {isFile(row) && (
        <span
          className="gr-letter"
          aria-hidden="true"
          style={{ color: `var(--${LETTERS[row.entry.status]?.colour ?? 'ink-2'})` }}
        >
          {row.entry.status}
        </span>
      )}
    </div>
  )
})

// One tree: the rows, the pick (the keyboard's place), and what the person asks of a row.
interface TreeProps {
  rows: Row[]
  pick: string | null
  setPick: (key: string | null) => void
  ask: (what: Ask, row: Row) => void
  list: boolean
  busy: boolean
  more: number
  picture: Picture
  /** The project's folder, absolute: with it a file's row drags as that file. */
  root?: string | undefined
  /** The repository's folder in the project; none or '' for the project's own. */
  at?: string | undefined
}

/** A file row's drag: the file of the project, as the Files tree drags it. Its handlers are on
 *  even with no folder to drag from, so a finger's long press never starts the web view's own
 *  drag (which ends the press, and the row's sheet never opens). */
function useRowDrag(rows: Row[], root: string | undefined, at: string | undefined) {
  const source = useDragSource((from) => {
    const key = from.closest<HTMLElement>('[data-key]')?.dataset['key']
    const row = rows.find((each) => each.key === key)
    if (root === undefined || row === undefined || !isFile(row)) return null
    const path = at ? `${at}/${row.entry.path}` : row.entry.path
    const entry = { root, path, folder: false }
    return { payload: { entries: [entry] }, names: [basename(row.entry.path)], folder: false }
  })
  return { onDragStart: source.onDragStart, onDragEnd: source.onDragEnd }
}

export function ChangeTree(props: TreeProps) {
  const { rows, pick, setPick, ask, list, busy, more, picture } = props
  const drag = useRowDrag(rows, props.root, props.at)
  const at = pick === null ? -1 : rows.findIndex((row) => row.key === pick)
  const finger = useCoarse()
  const sheet = useRowSheet(rows, ask, busy)
  useEffect(() => {
    if (at >= 0) document.getElementById(rowId(at))?.scrollIntoView?.({ block: 'nearest' })
  }, [at])
  function clicked(event: MouseEvent) {
    const target = event.target as Element
    const key = target.closest<HTMLElement>('.gr')?.dataset['key']
    const row = rows.find((one) => one.key === key)
    if (!row) return
    setPick(row.key)
    if (target.closest('button[data-sheet]')) return sheet.open(row.key)
    const button = target.closest<HTMLButtonElement>('button[data-ask]')
    if (button) {
      if (!button.disabled) ask(button.dataset['ask'] as Ask, row)
      return
    }
    ask(isFile(row) ? 'diff' : 'toggle', row)
  }
  function keyed(event: KeyboardEvent) {
    if (event.ctrlKey || event.altKey || (event.metaKey && event.key !== 'Backspace')) return
    const dest = move(rows, at, event.key)
    const row = rows[at]
    if (dest === null) {
      if (!row) return
      const action = actionOf(row, event.key)
      if (!action) return
      if (!busy || action === 'toggle' || action === 'diff') ask(action, row)
    } else {
      const next = rows[dest]
      if (next) setPick(next.key)
    }
    event.preventDefault()
  }
  return (
    <>
      <div
        className="git-tree"
        data-list={list || undefined}
        role="tree"
        aria-label="Changes"
        aria-multiselectable={false}
        tabIndex={0}
        aria-activedescendant={at >= 0 ? rowId(at) : undefined}
        onClick={clicked}
        onKeyDown={keyed}
        {...drag}
        {...(finger ? sheet.press : {})}
        onContextMenu={finger ? (event) => event.preventDefault() : undefined}
        onFocus={(event) => {
          // The keyboard's way in starts on the first row; a finger's tap picks its own row.
          const first = rows[0]
          if (at < 0 && first && !finger && event.target === event.currentTarget) setPick(first.key)
        }}
      >
        {rows.map((row, place) => (
          <TreeRow
            key={row.key}
            row={row}
            at={place}
            picked={place === at}
            list={list}
            busy={busy}
            picture={picture}
            finger={finger}
            drags={props.root !== undefined}
          />
        ))}
        {more > 0 && (
          <div className="gr gr-more" role="none">{`${more.toLocaleString('en-US')} more`}</div>
        )}
      </div>
      {sheet.element}
    </>
  )
}

function move(rows: Row[], at: number, key: string): number | null {
  if (key === 'ArrowDown') return Math.min(rows.length - 1, at + 1)
  if (key === 'ArrowUp') return Math.max(0, at - 1)
  if (key === 'Home') return 0
  if (key === 'End') return rows.length - 1
  const row = rows[at]
  if (!row) return null
  if (key === 'ArrowRight' && !isFile(row) && row.open)
    return (rows[at + 1]?.depth ?? -1) > row.depth ? at + 1 : at
  if (key === 'ArrowLeft' && (isFile(row) || !row.open))
    return rows.findLastIndex((one, i) => i < at && one.depth < row.depth)
  return null
}
function actionOf(row: Row, key: string): Ask | null {
  if (key === 'Enter') return isFile(row) ? 'diff' : 'toggle'
  if ((key === 'ArrowRight' || key === 'ArrowLeft') && !isFile(row)) return 'toggle'
  if (key === ' ') return spaced(row)
  return key === 'Backspace' || key === 'Delete' ? erased(row) : null
}
