/**
 * A streaming chat's rows, built again only from where its items changed. Each word the agent
 * writes replaces the last item and nothing else, yet a build from scratch reads every item of
 * the chat; here the rows before the change are kept, and the build starts again at the first item
 * of the row the change falls in (rows are placed left to right and none is changed by what
 * follows it: `rows.ts`). A change that can move an earlier row (a call that sits under another,
 * one a waiting call names as its parent, other launches or cards) builds from scratch. A row
 * whose content is the same as before is the same object, so the conversation draws only the rows
 * that changed (TERM-152).
 */
import type { Item, ItemId } from '@localix-code/contracts'

import type { Row, RowsContext } from './rows.ts'
import { placeRows, rowsContext, sameRow } from './rows.ts'

/** One build's rows and what the next build reads of it. */
export interface RowsMemo {
  readonly items: readonly Item[]
  readonly context: RowsContext
  readonly rows: readonly Row[]
  /** The index of each row's first item. */
  readonly starts: readonly number[]
}

function sameAnchors(a: ReadonlyMap<ItemId, string>, b: ReadonlyMap<ItemId, string>): boolean {
  if (a === b) return true
  if (a.size !== b.size) return false
  for (const [key, value] of a) if (b.get(key) !== value) return false
  return true
}

/** The index of the first item that is not the same object in both, or the shorter's length. */
function firstChange(before: readonly Item[], after: readonly Item[]): number {
  const most = Math.min(before.length, after.length)
  let at = 0
  while (at < most && before[at] === after[at]) at += 1
  return at
}

/** Whether `item`, changed, added or taken off, leaves where every earlier call sits as it was. */
function staysPut(item: Item | undefined, context: RowsContext): boolean {
  if (item === undefined || !('tool' in item && 'status' in item)) return true
  return item.parent === null && !context.children.has(item.id) && !context.awaited.has(item.id)
}

function changesOnlyFrom(prev: RowsMemo, items: readonly Item[], from: number): boolean {
  for (let at = from; at < prev.items.length; at += 1) {
    if (!staysPut(prev.items[at], prev.context)) return false
  }
  for (let at = from; at < items.length; at += 1) {
    if (!staysPut(items[at], prev.context)) return false
  }
  return true
}

/** The last row that starts before `from`, where the build starts again; -1 for none. */
function rowBefore(starts: readonly number[], from: number): number {
  let row = starts.length - 1
  while (row >= 0 && (starts[row] ?? 0) >= from) row -= 1
  return row
}

/** `next`, each row the same as the one in its place before taken as that object. */
function keep(before: readonly Row[], next: Row[], offset: number): Row[] {
  for (let at = 0; at < next.length; at += 1) {
    const was = before[offset + at]
    const now = next[at]
    if (was !== undefined && now !== undefined && sameRow(was, now)) next[at] = was
  }
  return next
}

function fromScratch(
  prev: RowsMemo | null,
  items: readonly Item[],
  launches: ReadonlySet<string>,
  anchors: ReadonlyMap<ItemId, string>,
): RowsMemo {
  const context = rowsContext(items, launches, anchors)
  const built = placeRows(items, 0, context)
  return { items, context, rows: keep(prev?.rows ?? [], built.rows, 0), starts: built.starts }
}

/** The rows of `items` (`toRows`), built again from `prev` only where the items changed. */
export function rowsAfter(
  prev: RowsMemo | null,
  items: readonly Item[],
  launches: ReadonlySet<string>,
  anchors: ReadonlyMap<ItemId, string>,
): RowsMemo {
  if (
    prev === null ||
    prev.context.launches !== launches ||
    !sameAnchors(prev.context.anchors, anchors)
  ) {
    return fromScratch(prev, items, launches, anchors)
  }
  const from = firstChange(prev.items, items)
  if (from === prev.items.length && from === items.length) return prev
  const row = rowBefore(prev.starts, from)
  if (row < 0 || !changesOnlyFrom(prev, items, from)) {
    return fromScratch(prev, items, launches, anchors)
  }
  const start = prev.starts[row] ?? 0
  const tail = placeRows(items, start, prev.context)
  return {
    items,
    context: prev.context,
    rows: [...prev.rows.slice(0, row), ...keep(prev.rows, tail.rows, row)],
    starts: [...prev.starts.slice(0, row), ...tail.starts],
  }
}
