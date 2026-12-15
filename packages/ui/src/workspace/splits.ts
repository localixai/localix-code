/**
 * What the person does to a work session's split tabs from the Pane menu and the tab menu
 * (docs/windows.md "The keyboard on panes", "A new pane"): a document put beside the pane in use
 * (Split Right, Split Down, Open in Split View), a pane taken out to a tab of its own (Move Pane to
 * New Tab), the keys moved to the pane on a side or the next one, a divider moved or let go of, the
 * tab made even, the pane in use zoomed and back. The row's tabs, one for each split and one for
 * each document in none, come from the documents' order. Pure.
 */
import type { Doc, WorkDocs } from './docs.ts'
import { docKey } from './docs.ts'
import type { Side } from './pane-geometry.ts'
import { dividerStep, laidOut, neighbour } from './pane-geometry.ts'
import type { PaneBranch } from './pane-tree.ts'
import { equalized, equalizedAt, leavesOf, resized, withBeside } from './pane-tree.ts'
import type { Split } from './split-keys.ts'
import { focusedIn, splitOf, splitsWithout, withSplits } from './split-keys.ts'

/** One tab of the row: the document it is named by and shows, and its split when it has one. */
export interface RowTab {
  /** The key it brings forward: its document's, a split's pane in focus. */
  readonly key: string
  readonly doc: Doc
  /** Every document it holds, in the order its panes lie. */
  readonly members: readonly string[]
  readonly split: Split | null
}

/** The row's tabs, each where the first document it holds stands. */
export function tabsOf(now: WorkDocs): readonly RowTab[] {
  const seen = new Set<Split>()
  const byKey = new Map(now.docs.map((doc) => [docKey(doc), doc]))
  return now.docs.flatMap((doc): RowTab[] => {
    const key = docKey(doc)
    const split = splitOf(now.splits, key)
    if (split === null) return [{ key, doc, members: [key], split: null }]
    if (seen.has(split)) return []
    seen.add(split)
    const focused = byKey.get(split.focus) ?? doc
    const members = leavesOf(split.tree).filter((one) => byKey.has(one))
    return [{ key: split.focus, doc: focused, members, split }]
  })
}

/** The split of the tab in front, or none. */
export const frontSplit = (now: WorkDocs): Split | null =>
  now.front === null ? null : splitOf(now.splits, now.front)

/** The splits with `split` made `next`. */
const replaced = (now: WorkDocs, split: Split, next: Split): WorkDocs => ({
  ...now,
  splits: (now.splits ?? []).map((one) => (one === split ? next : one)),
})

/**
 * `doc` put beside pane `beside` that way (`across`: to its right, else under it; before it when
 * `ahead`: to its left or over it), in front with
 * the keys: opened when it is not, taken from the tab or split it was in. Nothing beside itself.
 */
export function splitBeside(
  now: WorkDocs,
  beside: string,
  doc: Doc,
  side: { readonly across: boolean; readonly ahead?: boolean },
): WorkDocs {
  const key = docKey(doc)
  const there = now.docs.some((each) => docKey(each) === beside)
  if (key === beside || !there) return now
  const docs = now.docs.some((each) => docKey(each) === key) ? now.docs : [...now.docs, doc]
  const rest = splitsWithout(now.splits, key)
  const home = splitOf(rest, beside)
  const tree: PaneBranch =
    home === null
      ? (withBeside({ leaf: beside }, beside, key, side) as PaneBranch)
      : (withBeside(home.tree, beside, key, side) as PaneBranch)
  const split: Split = { tree, focus: key }
  const splits = home === null ? [...rest, split] : rest.map((one) => (one === home ? split : one))
  return { ...now, docs, front: key, splits }
}

/** Open in Split View: the tab `key` stands for put to the right of the pane in front, which
 * keeps the keys. */
export function besideFront(now: WorkDocs, key: string): WorkDocs {
  const doc = now.docs.find((each) => docKey(each) === key)
  const beside = now.front
  if (doc === undefined || beside === null) return now
  const next = splitBeside(now, beside, doc, { across: true })
  return next === now
    ? now
    : { ...next, front: beside, ...withSplits(focusedIn(next.splits, beside)) }
}

/** Move Pane to New Tab: pane `key` out of its split, a tab of its own right after it, in front. */
export function paneOut(now: WorkDocs, key: string): WorkDocs {
  const split = splitOf(now.splits, key)
  const doc = now.docs.find((each) => docKey(each) === key)
  if (split === null || doc === undefined) return now
  const members = new Set(leavesOf(split.tree))
  const rest = now.docs.filter((each) => docKey(each) !== key)
  const first = rest.findIndex((each) => members.has(docKey(each)))
  const after = rest.findIndex((each, at) => at > first && !members.has(docKey(each)))
  const at = after < 0 ? rest.length : after
  const docs = [...rest.slice(0, at), doc, ...rest.slice(at)]
  const splits = splitsWithout(now.splits, key)
  return { docs, front: key, ...(now.closed ? { closed: now.closed } : {}), ...withSplits(splits) }
}

/** The tab in front's split changed by `how`, its zoom let go first where `whole` asks. */
function inFront(now: WorkDocs, how: (split: Split) => Split | null, whole = true): WorkDocs {
  const split = frontSplit(now)
  if (split === null) return now
  const base: Split = whole ? { tree: split.tree, focus: split.focus } : split
  const next = how(base)
  return next === null ? now : replaced(now, split, next)
}

/** Zoom Pane: the pane in focus alone over its tab, or the tab whole again. */
export const zoomToggled = (now: WorkDocs): WorkDocs =>
  inFront(
    now,
    (split) =>
      split.zoomed ? { tree: split.tree, focus: split.focus } : { ...split, zoomed: true },
    false,
  )

/** Equalize Panes: every branch of the tab in front even by what its children hold. */
export const equalizedFront = (now: WorkDocs): WorkDocs =>
  inFront(now, (split) => ({ ...split, tree: equalized(split.tree) as PaneBranch }))

/** The divider before child `at` of the branch at `path`, in the split pane `key` is in, let go. */
export function dividerSet(
  now: WorkDocs,
  key: string,
  divider: { readonly path: readonly number[]; readonly at: number; readonly share: number },
): WorkDocs {
  const split = splitOf(now.splits, key)
  if (split === null) return now
  const tree = resized(split.tree, divider.path, divider.at, divider.share) as PaneBranch
  return replaced(now, split, { tree, focus: split.focus })
}

/** The branch at `path` of the split pane `key` is in made even (a divider's double click). */
export function branchEqualized(now: WorkDocs, key: string, path: readonly number[]): WorkDocs {
  const split = splitOf(now.splits, key)
  if (split === null) return now
  const tree = equalizedAt(split.tree, path) as PaneBranch
  return replaced(now, split, { tree, focus: split.focus })
}

/** A unit room the panes are laid in to find a neighbour: only where they lie matters. */
const ROOM = { x: 0, y: 0, w: 1000, h: 1000 }

/** The keys to the pane on `side` of the one in focus, drawn whole; none past the tab's edge. */
export function paneToward(now: WorkDocs, side: Side): WorkDocs {
  const split = frontSplit(now)
  if (split === null) return now
  const next = neighbour(laidOut(split.tree, ROOM), split.focus, side)
  if (next === null) return now
  return { ...replaced(now, split, { tree: split.tree, focus: next }), front: next }
}

/** The keys to the next pane in the order they lie (`step` 1) or the one before, round, zoom kept. */
export function paneStepped(now: WorkDocs, step: 1 | -1): WorkDocs {
  const split = frontSplit(now)
  if (split === null) return now
  const leaves = leavesOf(split.tree)
  const at = leaves.indexOf(split.focus)
  const next = leaves[(at + step + leaves.length) % leaves.length] ?? split.focus
  return { ...replaced(now, split, { ...split, focus: next }), front: next }
}

/** The divider on `side` of the pane in focus moved a step (`by` of its branch), drawn whole. */
export function dividerMoved(now: WorkDocs, side: Side, by: number): WorkDocs {
  return inFront(now, (split) => {
    const step = dividerStep(split.tree, split.focus, side, by)
    if (step === null) return null
    return { ...split, tree: resized(split.tree, step.path, step.at, step.share) as PaneBranch }
  })
}
