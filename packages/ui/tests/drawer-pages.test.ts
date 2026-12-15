/**
 * The line under the drawer's tabs: on a tab's box when its page is shown, between two boxes
 * while the pages scroll, and held at the ends when the row is pulled past them.
 */
import { describe, expect, test } from 'bun:test'

import { lineAt } from '../src/drawer/drawer-pages.tsx'

const boxes = [
  { left: 0, width: 50 },
  { left: 80, width: 40 },
]

describe('the tab line', () => {
  test("on a page, the line is its tab's box", () => {
    expect(lineAt(boxes, 0)).toEqual({ left: 0, width: 50 })
    expect(lineAt(boxes, 1)).toEqual({ left: 80, width: 40 })
  })

  test('halfway between pages, halfway between the boxes', () => {
    expect(lineAt(boxes, 0.5)).toEqual({ left: 40, width: 45 })
  })

  test('pulled past either end, it stays on the end tab; no tabs, no line', () => {
    expect(lineAt(boxes, -0.3)).toEqual({ left: 0, width: 50 })
    expect(lineAt(boxes, 1.4)).toEqual({ left: 80, width: 40 })
    expect(lineAt([], 0)).toEqual({ left: 0, width: 0 })
  })
})
