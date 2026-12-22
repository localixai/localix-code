/**
 * The keyboard in the Files tree: the row it is on is the tree's one Tab stop and has the focus
 * itself, so Return, F2 and ⌘⌫ are that row's (`tree-entry.tsx`, `tree-manage.tsx`). The arrows,
 * Home and End go as in Git's tree (`tree-move.ts`); Right opens a closed folder and Left closes an
 * open one. A row that goes while the keyboard is on it (thrown away, or a folder drawn as one row
 * with the only folder in it) leaves its place to the row now there.
 */
import type { FocusEvent, KeyboardEvent, RefObject } from 'react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'

import { treeMove } from '../lib/tree-move.ts'
import type { EntryRow, TreeRow } from './tree-rows.ts'
import { isEntryRow } from './tree-rows.ts'

/** The row the keyboard was last on: its path, and its place among the entries. */
interface Here {
  readonly path: string
  readonly at: number
}

const ROW = '[data-tree-path]'
const pathOf = (row: Element | null): string | undefined =>
  (row as HTMLElement | null)?.dataset['treePath']

/** Where `here` is among `entries` now: its row, the row its folder is drawn in with the folders
 *  in it, else the one at its place; the first row before the keyboard came. */
function placeOf(entries: readonly EntryRow[], here: Here | null): number {
  if (here === null) return 0
  const same = entries.findIndex((row) => row.path === here.path)
  if (same >= 0) return same
  const drawnIn = entries.findIndex(
    (row) => row.segments !== undefined && row.path.startsWith(`${here.path}/`),
  )
  return drawnIn >= 0 ? drawnIn : Math.max(0, Math.min(here.at, entries.length - 1))
}

export function useTreeKeys(
  rows: readonly TreeRow[],
  box: RefObject<HTMLElement | null>,
  toggle: (dir: string) => void,
) {
  const entries = useMemo(() => rows.filter(isEntryRow), [rows])
  const [here, setHere] = useState<Here | null>(null)
  const at = placeOf(entries, here)
  // What has the focus in the tree, to know it went with its row.
  const held = useRef<HTMLElement | null>(null)
  const focus = (to: number, options?: FocusOptions) => {
    const path = entries[to]?.path
    const all = Array.from(box.current?.querySelectorAll<HTMLElement>(ROW) ?? [])
    all.find((row) => pathOf(row) === path)?.focus(options)
  }
  useLayoutEffect(() => {
    if (held.current === null || held.current.isConnected) return
    held.current = null
    const now = document.activeElement
    if (now === null || now === document.body) focus(at, { preventScroll: true })
  })
  return {
    /** The path of the one row Tab stops at. */
    stop: entries[at]?.path,
    onFocus: (event: FocusEvent<HTMLElement>) => {
      const path = pathOf(event.target.closest(ROW))
      held.current = path === undefined ? null : event.target
      if (path !== undefined) setHere({ path, at: entries.findIndex((row) => row.path === path) })
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (event.target.isConnected) held.current = null
    },
    /** A key pressed on a row itself: one pressed in its menu or its name's field is theirs. */
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const row = entries[at]
      if (row === undefined || pathOf(event.target as Element) !== row.path) return
      const places = entries.map(({ depth, folder, open }) => ({
        depth,
        open: folder ? open : undefined,
      }))
      const to = treeMove(places, at, event.key)
      if (to !== null) focus(to)
      else if (row.folder && (event.key === 'ArrowRight' || event.key === 'ArrowLeft'))
        toggle(row.path)
      else return
      event.preventDefault()
    },
  }
}
