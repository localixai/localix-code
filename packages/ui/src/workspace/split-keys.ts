/**
 * A work session's split tabs by their panes' keys: each split is one tab of the row holding a
 * tree of its documents (`pane-tree.ts`), the pane that had the keys last, and whether it is
 * zoomed (that pane alone over the tab). A document is in at most one split; one not in any is a
 * tab of its own. What the documents (`docs.ts`) need of them when one closes, is renamed or is
 * read back, by key alone, so this knows no document.
 */
import type { PaneBranch } from './pane-tree.ts'
import { isLeaf, leavesOf, renamedPanes, treeOf, without } from './pane-tree.ts'

export interface Split {
  readonly tree: PaneBranch
  /** The pane that has the keys while the tab is shown, and gets them back when it is again. */
  readonly focus: string
  /** The pane in focus drawn alone over the tab (Zoom Pane, ⇧⌘↩). */
  readonly zoomed?: true
}

/** The split pane `key` is in, or none. */
export const splitOf = (splits: readonly Split[] | undefined, key: string): Split | null =>
  splits?.find((split) => leavesOf(split.tree).includes(key)) ?? null

/** The splits as a work session keeps them: none at all is no field. */
export const withSplits = (splits: readonly Split[]): { readonly splits?: readonly Split[] } =>
  splits.length === 0 ? {} : { splits }

/** The splits with pane `key` in focus in its own (a zoom goes along with the focus). */
export const focusedIn = (splits: readonly Split[] | undefined, key: string): readonly Split[] =>
  (splits ?? []).map((split) =>
    split.focus !== key && leavesOf(split.tree).includes(key) ? { ...split, focus: key } : split,
  )

/**
 * The pane that takes the keys when `key` leaves its split: the one before it in the order the
 * panes lie, else the one after.
 */
export function heirOf(split: Split, key: string): string | null {
  const leaves = leavesOf(split.tree)
  const at = leaves.indexOf(key)
  return leaves[at - 1] ?? leaves[at + 1] ?? null
}

/**
 * Pane `key` taken out of the split it is in, its share to the rest of its branch, the zoom let
 * go (no change leaves a tab zoomed on a tree it changed); a split left with one pane is a tab of
 * one document again.
 */
export function splitsWithout(splits: readonly Split[] | undefined, key: string): readonly Split[] {
  return (splits ?? []).flatMap((split) => {
    if (!leavesOf(split.tree).includes(key)) return [split]
    const tree = without(split.tree, key)
    if (tree === null || isLeaf(tree)) return []
    const focus = split.focus === key ? (heirOf(split, key) ?? leavesOf(tree)[0]) : split.focus
    return focus === undefined ? [] : [{ tree, focus }]
  })
}

/** The splits with each pane named again (a file renamed, its documents following). */
export const splitsRenamed = (
  splits: readonly Split[],
  rename: (key: string) => string,
): readonly Split[] =>
  splits.map((split) => ({
    ...split,
    tree: renamedPanes(split.tree, rename) as PaneBranch,
    focus: rename(split.focus),
  }))

/** The kept splits read back, each pane one of `known` and in one split only. */
export function splitsOf(value: unknown, known: ReadonlySet<string>): readonly Split[] {
  if (!Array.isArray(value)) return []
  const taken = new Set<string>()
  return value.flatMap((kept: unknown): Split[] => {
    if (typeof kept !== 'object' || kept === null) return []
    const { tree: shape, focus, zoomed } = kept as Record<string, unknown>
    const tree = treeOf(shape, (key) => known.has(key) && !taken.has(key))
    if (tree === null || isLeaf(tree)) return []
    const leaves = leavesOf(tree)
    if (new Set(leaves).size !== leaves.length) return []
    for (const leaf of leaves) taken.add(leaf)
    const first = leaves[0] ?? ''
    const focused = typeof focus === 'string' && leaves.includes(focus) ? focus : first
    return [{ tree, focus: focused, ...(zoomed === true ? { zoomed } : {}) }]
  })
}
