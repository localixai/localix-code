/**
 * One entry of the Files tree: pressed, it opens a folder or picks a file; its menu comes from
 * its "…", a right click or a long press; it is dragged as the project's entry (`drag/`), and a
 * folder takes a drop (a file's row passes one to its folder); a drag of a chosen row carries
 * every chosen entry (`tree-pick.ts`). The folder a drag is over is
 * marked, and the rows inside it outlined (`dropInside`), so where it lands is plain.
 */
import { useEffect, useRef } from 'react'

import type { DropRule, Started } from '../drag/use-drag.ts'
import { useDragSource, useDropTarget } from '../drag/use-drag.ts'
import { parentOf } from '../lib/paths.ts'
import { cn } from '../kit/cn.ts'
import { useHold } from '../lib/use-hold.ts'
import type { ChangeMarks } from './git-states.ts'
import type { TreeHands } from './tree-manage.tsx'
import { EntryMenu } from './tree-manage.tsx'
import { TreeRow } from './tree-row.tsx'
import type { EntryRow } from './tree-rows.ts'
import type { PressKeys } from './tree-pick.ts'

/** What a tree gives its entries for dragging and dropping. */
export interface EntryDrag {
  /** What a drag of the entry at `path` carries: it, or every entry chosen with it. */
  readonly take: (path: string) => Started
  /** The drop rule of a folder, which opens it when a drag lingers. */
  readonly rule: (dir: string) => DropRule
  /** The folder a drag is over now, or null; its rows are outlined. */
  readonly hover: (dir: string | null) => void
  /** Whether this row lies in the folder a drag is over. */
  readonly inside: boolean
  /** Whether this row is that folder. */
  readonly target: boolean
}

/** Whether an event began in the row's own elements: the row's menu is drawn in the floating
 * layer, and React still carries its clicks and keys up through the row. */
const own = (event: { currentTarget: Element; target: EventTarget }): boolean =>
  event.target instanceof Node && event.currentTarget.contains(event.target)

export function Entry(props: {
  readonly row: EntryRow
  /** Pressed, with how: ⌘ (or Ctrl) and ⇧ only change the choice. */
  readonly press: (keys: PressKeys) => void
  readonly hands: TreeHands | null
  readonly selected: boolean
  readonly focused: boolean
  readonly marks: ChangeMarks
  readonly drag: EntryDrag | null
}) {
  const { row, hands, marks, drag } = props
  const box = useRef<HTMLDivElement>(null)
  const dir = row.folder ? row.path : parentOf(row.path)
  const noRule: DropRule = { takes: () => null, drop: () => undefined }
  const target = useDropTarget(drag ? drag.rule(dir) : noRule)
  const hover = drag?.hover
  const over = target.over !== null
  useEffect(() => {
    if (over) hover?.(dir)
  }, [over, hover, dir])
  const source = useDragSource(() => drag?.take(row.path) ?? null)
  // A right click or a long press opens the row's menu, as its "…" does.
  const menu = () => box.current?.querySelector<HTMLButtonElement>('[data-entry-menu]')?.click()
  const hold = useHold(menu)
  return (
    <div
      ref={box}
      className={cn(
        'group/entry relative',
        drag?.target && 'lx-drop-into',
        drag?.inside && 'lx-drop-inside',
      )}
      {...(drag ? { ...source, ...target.props } : {})}
      onClick={(event) => {
        if (!own(event) || hold.held(event)) return
        props.press({ meta: event.metaKey || event.ctrlKey, shift: event.shiftKey })
      }}
      onContextMenu={(event) => {
        if (hold.onContextMenu(event) || hands === null || !own(event)) return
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
        // On the row's "…" they press it.
        if ((event.target as Element).closest('button') !== null) return
        event.preventDefault()
        props.press({ meta: false, shift: false })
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
