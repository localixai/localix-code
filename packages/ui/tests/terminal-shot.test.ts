/**
 * A terminal's picture for the agent, as painted: the page's ground under the whole screen, each
 * span at its cell in its own colours (inverse swapped, a default side the page's), invisible text
 * left out, and the cursor's box with the character under a block cursor in the ground's colour.
 */
import type { TerminalScreen } from '@localix-code/contracts'
import { expect, test } from 'bun:test'

import type { ShotLook } from '../src/terminals/terminal-shot.ts'
import { shotOps } from '../src/terminals/terminal-shot.ts'

const PAGE: ShotLook = { fg: '#eee', bg: '#111', cell: 8, line: 16 }

const screen = (over: Partial<TerminalScreen>): TerminalScreen => ({
  cols: 10,
  rows: 2,
  lines: [[], []],
  wrapped: [false, false],
  cursor: null,
  colors: null,
  alternate: false,
  found: null,
  ...over,
})

test('the ground first, then each span at its cell in its colours', () => {
  const ops = shotOps(
    screen({
      lines: [
        [
          { x: 0, text: '$ ', look: null, wide: false },
          { x: 2, text: 'ok', look: { fg: '#0f0', bg: '#222', bold: true }, wide: false },
        ],
        [{ x: 1, text: 'hid', look: { invisible: true }, wide: false }],
      ],
    }),
    PAGE,
  )
  expect(ops[0]).toEqual({ op: 'fill', x: 0, y: 0, w: 80, h: 32, color: '#111' })
  expect(ops.slice(1)).toEqual([
    { op: 'text', x: 0, y: 0, text: '$ ', color: '#eee', bold: false, italic: false, faint: false },
    { op: 'fill', x: 16, y: 0, w: 16, h: 16, color: '#222' },
    { op: 'text', x: 16, y: 0, text: 'ok', color: '#0f0', bold: true, italic: false, faint: false },
  ])
})

test('inverse swaps the colours, a default side taking the page’s', () => {
  const ops = shotOps(
    screen({ lines: [[{ x: 0, text: 'sel', look: { inverse: true }, wide: false }], []] }),
    PAGE,
  )
  expect(ops[1]).toEqual({ op: 'fill', x: 0, y: 0, w: 24, h: 16, color: '#eee' })
  expect(ops[2]).toMatchObject({ op: 'text', color: '#111' })
})

test('a block cursor is a box with its character over it in the ground’s colour', () => {
  const ops = shotOps(
    screen({
      lines: [[], [{ x: 0, text: 'abc', look: null, wide: false }]],
      cursor: { x: 1, y: 1, shape: 'block', blinking: false },
    }),
    PAGE,
  )
  expect(ops.at(-2)).toEqual({ op: 'fill', x: 8, y: 16, w: 8, h: 16, color: '#eee' })
  expect(ops.at(-1)).toMatchObject({ op: 'text', x: 8, y: 16, text: 'b', color: '#111' })
})

test('a bar cursor is a thin box at its cell’s left; none while the program hides it', () => {
  const bar = shotOps(screen({ cursor: { x: 3, y: 0, shape: 'bar', blinking: true } }), PAGE)
  expect(bar.at(-1)).toEqual({ op: 'fill', x: 24, y: 0, w: 2, h: 16, color: '#eee' })
  expect(shotOps(screen({}), PAGE)).toHaveLength(1)
})
