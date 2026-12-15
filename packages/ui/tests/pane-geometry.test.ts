/**
 * Where a split's panes lie: each pane its rectangle with a line between two, a divider on each
 * line moving the two beside it, and Split View's three ways (a tab alone takes the next beside it,
 * a split gives up its pane, a zoom is drawn whole).
 */
import { expect, test } from 'bun:test'

import type { Doc } from '../src/workspace/docs.ts'
import { docKey, NO_DOCS, opened } from '../src/workspace/docs.ts'
import { splitView } from '../src/workspace/pane-acts.ts'
import { sideAt } from '../src/workspace/pane-drop.tsx'
import { dividersOf, laidOut } from '../src/workspace/pane-geometry.ts'
import type { PaneBranch } from '../src/workspace/pane-tree.ts'
import { frontSplit, tabsOf, zoomToggled } from '../src/workspace/splits.ts'

// A | (B over C), A a third.
const TREE: PaneBranch = {
  across: true,
  kids: [
    { leaf: 'a' },
    { across: false, kids: [{ leaf: 'b' }, { leaf: 'c' }], shares: [0.5, 0.5] },
  ],
  shares: [1 / 3, 2 / 3],
}
const ROOM = { x: 0, y: 0, w: 301, h: 201 }

test('each pane takes its share of its branch, a line between two', () => {
  expect(laidOut(TREE, ROOM)).toEqual([
    ['a', { x: 0, y: 0, w: 100, h: 201 }],
    ['b', { x: 101, y: 0, w: 200, h: 100 }],
    ['c', { x: 101, y: 101, w: 200, h: 100 }],
  ])
})

test('a divider stands on each line, with the shares of the two beside it', () => {
  const lines = dividersOf(TREE, ROOM).map((d) => [d.path, d.at, d.across, d.line, d.free])
  expect(lines).toEqual([
    [[], 1, true, { x: 100, y: 0, w: 1, h: 201 }, 300],
    [[1], 1, false, { x: 101, y: 100, w: 200, h: 1 }, 200],
  ])
})

const one: Doc = { kind: 'terminal', id: 'one' }
const two: Doc = { kind: 'file', path: 'two.ts' }

test('Split View takes the next tab beside a tab alone, and in a split gives its pane back', () => {
  const docs = opened(opened(opened(NO_DOCS, one), two), one)
  const split = splitView(docs)
  expect(tabsOf(split).map((tab) => tab.members)).toEqual([[docKey(one), docKey(two)]])
  expect(tabsOf(splitView(split))).toHaveLength(2)
  expect(frontSplit(splitView(zoomToggled(split)))?.zoomed).toBeUndefined()
})

test('a tab over a pane lands on the side whose edge the pointer is nearest', () => {
  const box = { left: 0, top: 0, right: 400, bottom: 200, width: 400, height: 200 } as DOMRect
  expect(sideAt(box, 30, 100)).toBe('left')
  expect(sideAt(box, 390, 100)).toBe('right')
  expect(sideAt(box, 200, 10)).toBe('up')
  expect(sideAt(box, 200, 195)).toBe('down')
})
