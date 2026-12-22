/**
 * A tab's tree of panes (ported from the former Mac app, branch `archive/old-apps`,
 * `apps/desktop/src/layout/tree.rs`, `shape.rs`): a leaf is one pane, named by its document's key;
 * a branch lays its children side by side (`across`) or one above the other, each with its share of
 * the branch. A pane beside a split of the same way is one more child of that branch, never a
 * branch of its own, and no branch holds fewer than two children. Pure: the documents (`docs.ts`)
 * and their splits (`splits.ts`) take it.
 */

export interface PaneLeaf {
  readonly leaf: string
}

export interface PaneBranch {
  /** Side by side when true, else one above the other. */
  readonly across: boolean
  readonly kids: readonly PaneTree[]
  /** Each child's part of the branch, in its order; together one. */
  readonly shares: readonly number[]
}

export type PaneTree = PaneLeaf | PaneBranch

/** The least share a child keeps of its branch, so no pane is squeezed out of sight. */
export const LEAST_SHARE = 0.1

export const isLeaf = (tree: PaneTree): tree is PaneLeaf => 'leaf' in tree

/** Every pane of the tree, in the order they lie (left to right, top to bottom). */
export const leavesOf = (tree: PaneTree): readonly string[] =>
  isLeaf(tree) ? [tree.leaf] : tree.kids.flatMap(leavesOf)

const total = (shares: readonly number[]): number => shares.reduce((sum, one) => sum + one, 0)

/** Shares scaled to one together; even where they come to nothing. */
const evened = (shares: readonly number[]): readonly number[] => {
  const whole = total(shares)
  return whole > 0 ? shares.map((one) => one / whole) : shares.map(() => 1 / shares.length)
}

/**
 * A branch made whole again: a child of its own way taken into it (its children sharing its
 * share), and a branch of one child that child. Null for none.
 */
function branchOf(across: boolean, kids: readonly PaneTree[], shares: readonly number[]) {
  const flat: PaneTree[] = []
  const parts: number[] = []
  kids.forEach((kid, at) => {
    const share = shares[at] ?? 0
    if (!isLeaf(kid) && kid.across === across) {
      kid.kids.forEach((inner, i) => {
        flat.push(inner)
        parts.push(share * (kid.shares[i] ?? 0))
      })
    } else {
      flat.push(kid)
      parts.push(share)
    }
  })
  if (flat.length === 0) return null
  if (flat.length === 1) return flat[0] ?? null
  return { across, kids: flat, shares: evened(parts) }
}

/**
 * Pane `key` put beside pane `beside` that way (`across`: side by side, else one above the
 * other), after it, or before it when `ahead` (a tab let go on a pane's left or top edge), the two
 * sharing the room `beside` had. The tree as it was when `beside` is none of it.
 */
export function withBeside(
  tree: PaneTree,
  beside: string,
  key: string,
  side: { readonly across: boolean; readonly ahead?: boolean },
): PaneTree {
  const { across, ahead = false } = side
  if (isLeaf(tree)) {
    if (tree.leaf !== beside) return tree
    const pair = ahead ? [{ leaf: key }, tree] : [tree, { leaf: key }]
    return { across, kids: pair, shares: [0.5, 0.5] }
  }
  const at = tree.kids.findIndex((kid) => isLeaf(kid) && kid.leaf === beside)
  if (at >= 0 && tree.across === across) {
    const half = (tree.shares[at] ?? 0) / 2
    const cut = ahead ? at : at + 1
    const kids = [...tree.kids.slice(0, cut), { leaf: key }, ...tree.kids.slice(cut)]
    const shares = [...tree.shares.slice(0, at), half, half, ...tree.shares.slice(at + 1)]
    return { across, kids, shares }
  }
  const kids = tree.kids.map((kid) => withBeside(kid, beside, key, side))
  return branchOf(tree.across, kids, tree.shares) ?? tree
}

/** Pane `key` taken out, its share to the rest of its branch; null when nothing is left. */
export function without(tree: PaneTree, key: string): PaneTree | null {
  if (isLeaf(tree)) return tree.leaf === key ? null : tree
  const kept = tree.kids.map((kid) => without(kid, key))
  const kids = kept.filter((kid): kid is PaneTree => kid !== null)
  const shares = tree.shares.filter((_, at) => kept[at] !== null)
  return branchOf(tree.across, kids, evened(shares))
}

/** The same branch with each pane named again by `rename`. */
export const renamedPanes = (branch: PaneBranch, rename: (key: string) => string): PaneBranch => ({
  ...branch,
  kids: branch.kids.map((kid) =>
    isLeaf(kid) ? { leaf: rename(kid.leaf) } : renamedPanes(kid, rename),
  ),
})

/**
 * How many panes a tree lays along one way: a pane is one; a branch of that way its children's
 * together, a branch of the other way its widest child's.
 */
export function span(tree: PaneTree, across: boolean): number {
  if (isLeaf(tree)) return 1
  const spans = tree.kids.map((kid) => span(kid, across))
  return tree.across === across ? total(spans) : Math.max(1, ...spans)
}

/** Every branch's shares made even by what its children hold: a pane beside a pair takes a third. */
export function equalized(branch: PaneBranch): PaneBranch {
  const spans = branch.kids.map((kid) => span(kid, branch.across))
  const kids = branch.kids.map((kid) => (isLeaf(kid) ? kid : equalized(kid)))
  return { ...branch, kids, shares: evened(spans) }
}

/** The branch at `path` (each child's place down from the root), or none. */
export function branchAt(tree: PaneTree, path: readonly number[]): PaneBranch | null {
  if (isLeaf(tree)) return null
  const [first, ...rest] = path
  if (first === undefined) return tree
  const kid = tree.kids[first]
  return kid === undefined ? null : branchAt(kid, rest)
}

/** `branch` with the branch at `path` under it changed by `how`. */
function atPath(
  branch: PaneBranch,
  path: readonly number[],
  how: (b: PaneBranch) => PaneBranch,
): PaneBranch {
  const [first, ...rest] = path
  if (first === undefined) return how(branch)
  const kids = branch.kids.map((kid, at) =>
    at === first && !isLeaf(kid) ? atPath(kid, rest, how) : kid,
  )
  return { ...branch, kids }
}

/**
 * The divider before child `at` of the branch at `path` moved so the children before it share
 * `share` of the branch: the two beside it give and take, each keeping its least.
 */
export function resized(
  tree: PaneBranch,
  path: readonly number[],
  at: number,
  share: number,
): PaneBranch {
  return atPath(tree, path, (branch) => {
    const before = total(branch.shares.slice(0, at - 1))
    const pair = (branch.shares[at - 1] ?? 0) + (branch.shares[at] ?? 0)
    const left = Math.min(pair - LEAST_SHARE, Math.max(LEAST_SHARE, share - before))
    if (at < 1 || at >= branch.kids.length || pair < 2 * LEAST_SHARE) return branch
    const shares = branch.shares.map((one, i) =>
      i === at - 1 ? left : i === at ? pair - left : one,
    )
    return { ...branch, shares }
  })
}

/** The branch at `path` made even by what its children hold (a divider's Home, its double click). */
export const equalizedAt = (tree: PaneBranch, path: readonly number[]): PaneBranch =>
  atPath(tree, path, equalized)

/** Each child's place down from the root to pane `key`, or none. */
export function pathTo(tree: PaneTree, key: string): readonly number[] | null {
  if (isLeaf(tree)) return tree.leaf === key ? [] : null
  for (const [at, kid] of tree.kids.entries()) {
    const below = pathTo(kid, key)
    if (below !== null) return [at, ...below]
  }
  return null
}

/** A kept tree read back with only the panes `known` keeps; null when it does not read. */
export function treeOf(value: unknown, known: (key: string) => boolean): PaneTree | null {
  if (typeof value !== 'object' || value === null) return null
  const { leaf, across, kids, shares } = value as Record<string, unknown>
  if (typeof leaf === 'string') return known(leaf) ? { leaf } : null
  if (typeof across !== 'boolean' || !Array.isArray(kids) || !Array.isArray(shares)) return null
  const read = kids.map((kid) => treeOf(kid, known))
  const parts = kids.map((_, at) => {
    const one: unknown = shares[at]
    return typeof one === 'number' && one > 0 ? one : 0
  })
  const kept = read.filter((kid): kid is PaneTree => kid !== null)
  return branchOf(across, kept, evened(parts.filter((_, at) => read[at] !== null)))
}
