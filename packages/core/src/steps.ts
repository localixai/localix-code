/**
 * Tools' changes to one file as steps in the order the tools ran, and the file before and after
 * them from the file as it is now: the landed steps undone last-first back to the file before
 * the first, the pending ones applied forward to the file after the last. A file added or
 * deleted has an empty side; null wherever a patch no longer applies.
 */
import type { DiffFile, ItemId, SessionId, ToolStatus } from '@localix-code/contracts'
import type { PatchFile } from '@localix-code/patch'
import { applyForward, applyReverse } from '@localix-code/patch'

import type { FileChange, Step } from './state.ts'
import { DONE } from './tools.ts'
import type { Tx } from './tx.ts'
import { findItem, liveOf } from './tx.ts'

export interface Sides {
  readonly before: string
  readonly after: string
}

/** The two sides as a change's own hunks have them: what is shown when its patch no longer applies. */
export function sides(change: PatchFile | DiffFile): Sides {
  const lines = change.hunks.flatMap((hunk) => hunk.lines)
  const join = (keep: (line: (typeof lines)[number]) => boolean) =>
    lines
      .filter(keep)
      .map((line) => `${line.text}\n`)
      .join('')
  return { before: join((line) => line.old !== null), after: join((line) => line.new !== null) }
}

const ADDED: Readonly<Record<string, boolean>> = { add: true }
const DELETED: Readonly<Record<string, boolean>> = { delete: true }

/** The file after the change, from the file before it. */
function forth(text: string, patch: PatchFile): string | null {
  return DELETED[patch.op] ? '' : applyForward(text, patch)
}

/** The file before the change, from the file after it. */
function back(text: string, patch: PatchFile): string | null {
  if (ADDED[patch.op]) return ''
  return applyReverse(DELETED[patch.op] ? '' : text, patch)
}

/** The file before every landed step, undone last-first from the file now. */
export function undone(now: string, steps: readonly Step[]): string | null {
  return steps
    .filter((step) => step.done)
    .reduceRight<string | null>(
      (text, step) => (text === null ? null : back(text, step.patch)),
      now,
    )
}

/** Before the landed steps and after the pending ones, from the file now. */
export function span(now: string, steps: readonly Step[]): Sides | null {
  const before = undone(now, steps)
  const after = steps
    .filter((step) => !step.done)
    .reduce<string | null>((text, step) => (text === null ? null : forth(text, step.patch)), now)
  return before === null || after === null ? null : { before, after }
}

/** Whether the tool's change has landed: it ended and no question is open on it. */
function landed(tx: Tx, session: SessionId, tool: ItemId): boolean {
  const item = findItem(tx, session, tool)
  const status: ToolStatus = item && 'status' in item ? item.status : 'completed'
  const asks = tx.state.view.open[session]?.asks ?? []
  return DONE[status] && !asks.some((ask) => 'tool' in ask && ask.tool === tool)
}

/** The tool's title, or null when it has none. */
export function toolTitle(tx: Tx, session: SessionId, tool: ItemId): string | null {
  const item = findItem(tx, session, tool)
  return item && 'title' in item && item.title ? item.title : null
}

/** The tools once each, in the order they ran (their items'); ones not shown after, as given. */
export function inOrder(tx: Tx, session: SessionId, tools: readonly ItemId[]): ItemId[] {
  const items = tx.state.view.open[session]?.items ?? []
  const at = (tool: ItemId) => {
    const index = items.findIndex((item) => item.id === tool)
    return index < 0 ? items.length : index
  }
  return [...new Set(tools)].toSorted((a, b) => at(a) - at(b))
}

/** The patch the tool made to the file, if it touched it. */
function patchOf(tx: Tx, session: SessionId, tool: ItemId, path: string): PatchFile | undefined {
  return liveOf(tx, session)?.patches[`${tool}\u0000${path}`]
}

/** The tools' changes to one file now, in order; the tools that did not touch it left out. */
export function stepsOf(tx: Tx, change: FileChange): Step[] {
  return inOrder(tx, change.session, change.tools).flatMap((tool) => {
    const patch = patchOf(tx, change.session, tool, change.path)
    return patch ? [{ tool, patch, done: landed(tx, change.session, tool) }] : []
  })
}

/** Each file the tools touched, with its tools' changes in order. */
export function filesOf(
  tx: Tx,
  session: SessionId,
  tools: readonly ItemId[],
): { readonly path: string; readonly steps: Step[] }[] {
  const ordered = inOrder(tx, session, tools)
  const paths = new Set<string>()
  for (const tool of ordered) {
    for (const key of Object.keys(liveOf(tx, session)?.patches ?? {})) {
      if (key.startsWith(`${tool}\u0000`)) paths.add(key.slice(tool.length + 1))
    }
  }
  return [...paths].map((path) => ({ path, steps: stepsOf(tx, { session, path, tools: ordered }) }))
}
