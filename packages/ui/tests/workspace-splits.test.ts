/**
 * A work session's split tabs, as the Pane menu works them: a split is one tab of the row whatever
 * it holds; a pane closed gives the keys to the one before it and its share to its branch; a pane
 * taken out is a tab of its own right after; the keys move by the panes' places; Equalize evens by
 * what each side holds; a zoom goes with the focus and is let go by any change to the tree; a split
 * is kept across a reload and read back without what is gone.
 */
import { expect, test } from 'bun:test'

import type { Doc, WorkDocs } from '../src/workspace/docs.ts'
import {
  closed,
  docKey,
  moved,
  NO_DOCS,
  opened,
  renamed,
  sessionsOf,
} from '../src/workspace/docs.ts'
import { branchAt, leavesOf } from '../src/workspace/pane-tree.ts'
import {
  besideFront,
  branchEqualized,
  dividerMoved,
  dividerSet,
  equalizedFront,
  frontSplit,
  paneOut,
  paneStepped,
  paneToward,
  splitBeside,
  tabsOf,
  zoomToggled,
} from '../src/workspace/splits.ts'

const a: Doc = { kind: 'terminal', id: 'a' }
const b: Doc = { kind: 'terminal', id: 'b' }
const c: Doc = { kind: 'file', path: 'src/c.ts' }
const d: Doc = { kind: 'diff', path: 'src/c.ts' }
const [A, B, C, D] = [a, b, c, d].map(docKey) as [string, string, string, string]

const RIGHT = { across: true }
const DOWN = { across: false }

const three = (): WorkDocs => opened(opened(opened(NO_DOCS, a), c), d)

test('Split Right puts a new pane beside the one in use: one tab of two panes, the new in front', () => {
  const now = splitBeside(three(), A, b, RIGHT)
  expect(tabsOf(now).map((tab) => tab.members)).toEqual([[A, B], [C], [D]])
  expect(now.front).toBe(B)
  expect(frontSplit(now)?.tree).toEqual({
    across: true,
    kids: [{ leaf: A }, { leaf: B }],
    shares: [0.5, 0.5],
  })
})

test('a pane beside a split of the same way is one more child of it; the other way nests', () => {
  const right = splitBeside(splitBeside(three(), A, b, RIGHT), B, c, RIGHT)
  expect(frontSplit(right)?.tree.shares).toEqual([0.5, 0.25, 0.25])
  const down = splitBeside(splitBeside(three(), A, b, RIGHT), B, c, DOWN)
  expect(frontSplit(down)?.tree.kids[1]).toEqual({
    across: false,
    kids: [{ leaf: B }, { leaf: C }],
    shares: [0.5, 0.5],
  })
  expect(tabsOf(down).map((tab) => tab.members)).toEqual([[A, B, C], [D]])
})

test('closing a pane gives the keys to the one before it; a split of one pane is a tab again', () => {
  const split = splitBeside(splitBeside(three(), A, b, RIGHT), B, c, RIGHT)
  const two = closed(split, C)
  expect(two.front).toBe(B)
  expect(leavesOf(frontSplit(two)?.tree ?? { leaf: '' })).toEqual([A, B])
  const one = closed(two, B)
  expect(one.splits).toBeUndefined()
  expect(one.front).toBe(A)
  expect(tabsOf(one).map((tab) => tab.key)).toEqual([A, D])
})

test('Move Pane to New Tab: the pane a tab of its own right after the split, in front', () => {
  const split = splitBeside(splitBeside(three(), A, c, RIGHT), C, b, DOWN)
  const out = paneOut(split, C)
  expect(tabsOf(out).map((tab) => tab.members)).toEqual([[A, B], [C], [D]])
  expect(out.front).toBe(C)
})

test('Open in Split View puts the tab to the right of the pane in front, which keeps the keys', () => {
  const now = besideFront(opened(three(), a), D)
  expect(tabsOf(now).map((tab) => tab.members)).toEqual([[A, D], [C]])
  expect(now.front).toBe(A)
  expect(frontSplit(now)?.focus).toBe(A)
})

test('the keys move to the pane on a side, nothing past the edge; next and previous go round', () => {
  // A | (B over C)
  const split = splitBeside(splitBeside(three(), A, b, RIGHT), B, c, DOWN)
  expect(paneToward(split, 'left').front).toBe(A)
  expect(paneToward(split, 'right').front).toBe(C)
  expect(paneToward(paneToward(split, 'left'), 'right').front).toBe(B)
  expect(paneToward(split, 'down').front).toBe(C)
  expect(paneStepped(split, 1).front).toBe(A)
  expect(paneStepped(split, -1).front).toBe(B)
})

test('Equalize evens by what each child holds: a pane beside a pair takes a third', () => {
  const split = splitBeside(splitBeside(three(), A, b, RIGHT), B, c, RIGHT)
  const even = equalizedFront(split)
  expect(frontSplit(even)?.tree.shares).toEqual([1 / 3, 1 / 3, 1 / 3])
})

test('a divider moved by the arrows keeps each side its least', () => {
  const split = splitBeside(three(), A, b, RIGHT)
  const step = dividerMoved(split, 'left', 0.05)
  expect(frontSplit(step)?.tree.shares[0]).toBeCloseTo(0.45)
  let far = split
  for (let i = 0; i < 20; i += 1) far = dividerMoved(far, 'right', 0.2)
  expect(frontSplit(far)?.tree.shares[0]).toBeCloseTo(0.9)
})

/** The shares of the branch second in the second of the front tab's tree. */
const lower = (now: WorkDocs) => branchAt(frontSplit(now)?.tree ?? { leaf: '' }, [1, 1])?.shares

test('a divider dragged moves its own branch alone, wherever it stands; two clicks make it even', () => {
  // A | (B over C | D)
  const inner = splitBeside(splitBeside(three(), A, b, RIGHT), B, c, DOWN)
  const split = splitBeside(inner, C, d, RIGHT)
  const dragged = dividerSet(zoomToggled(split), D, { path: [1, 1], at: 1, share: 0.7 })
  expect(lower(dragged)?.map((one) => one.toFixed(2))).toEqual(['0.70', '0.30'])
  expect(frontSplit(dragged)?.tree.shares).toEqual([0.5, 0.5])
  expect(frontSplit(dragged)?.focus).toBe(D)
  expect(frontSplit(dragged)?.zoomed).toBeUndefined()
  expect(lower(branchEqualized(dragged, A, [1, 1]))).toEqual([0.5, 0.5])
  // The root's evening goes all the way down, by what each side holds.
  const even = branchEqualized(dragged, A, [])
  expect(frontSplit(even)?.tree.shares).toEqual([1 / 3, 2 / 3])
  expect(lower(even)).toEqual([0.5, 0.5])
  const whole = frontSplit(split)?.tree
  // A path to a pane, or past the tree, moves nothing.
  const at = { at: 1, share: 0.7 }
  expect(frontSplit(dividerSet(split, A, { path: [0], ...at }))?.tree).toEqual(whole)
  expect(frontSplit(dividerSet(split, A, { path: [4], ...at }))?.tree).toEqual(whole)
  expect(dividerSet(split, 'none', { path: [], ...at })).toBe(split)
})

test('a zoom goes with the focus and is let go when the tree changes', () => {
  const zoomed = zoomToggled(splitBeside(three(), A, b, RIGHT))
  expect(frontSplit(zoomed)?.zoomed).toBe(true)
  expect(frontSplit(paneStepped(zoomed, 1))?.zoomed).toBe(true)
  expect(frontSplit(equalizedFront(zoomed))?.zoomed).toBeUndefined()
  expect(frontSplit(zoomToggled(zoomed))?.zoomed).toBeUndefined()
})

test('a split moves along the row as one tab', () => {
  const split = splitBeside(three(), A, b, RIGHT)
  const end = moved(split, B, null)
  expect(tabsOf(end).map((tab) => tab.members)).toEqual([[C], [D], [A, B]])
})

test('a file renamed in a split keeps its place in the tree', () => {
  const split = splitBeside(three(), C, a, RIGHT)
  const after = renamed(split, 'src/c.ts', 'src/e.ts')
  expect(leavesOf(frontSplit(after)?.tree ?? { leaf: '' })).toEqual(['f:src/e.ts', A])
})

test('a split is kept across a reload; a pane that no longer reads leaves it', () => {
  const split = zoomToggled(splitBeside(splitBeside(three(), A, b, RIGHT), B, c, RIGHT))
  const back = sessionsOf(JSON.parse(JSON.stringify({ s: split })))
  expect(back['s']).toEqual(split)
  const gone = JSON.parse(JSON.stringify({ s: split }))
  gone.s.docs = gone.s.docs.filter((doc: Doc) => docKey(doc) !== C)
  expect(leavesOf(sessionsOf(gone)['s']?.splits?.[0]?.tree ?? { leaf: '' })).toEqual([A, B])
})

test('a tab let go on a pane’s left or top edge lands before it', () => {
  const left = splitBeside(three(), C, a, { across: true, ahead: true })
  expect(leavesOf(frontSplit(left)?.tree ?? { leaf: '' })).toEqual([A, C])
  const over = splitBeside(splitBeside(three(), A, b, RIGHT), B, c, { across: false, ahead: true })
  expect(frontSplit(over)?.tree.kids[1]).toEqual({
    across: false,
    kids: [{ leaf: C }, { leaf: B }],
    shares: [0.5, 0.5],
  })
})
