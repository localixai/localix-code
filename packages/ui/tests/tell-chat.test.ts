/**
 * The open file the workspace tells its chat: a caret selects no lines, a selection that ends at
 * a line's start leaves that line out, and the file is named by its whole path with its name as
 * the chip's label, as VS Code and the desktop name theirs.
 */
import { expect, test } from 'bun:test'

import { linesOf } from '../src/editor/selection.ts'
import { activeEditor, terminalSight } from '../src/workspace/tell-chat.ts'

const TEXT = 'one\ntwo\nthree\n'

/** The line holding `offset` of TEXT, as the editor's document gives it. */
function lineAt(offset: number) {
  const starts = TEXT.split('\n').reduce<number[]>(
    (all, line) => [...all, (all.at(-1) ?? 0) + line.length + 1],
    [0],
  )
  const index = starts.findLastIndex((start) => start <= offset)
  return { number: index + 1, from: starts[index] ?? 0 }
}

test('a caret selects no lines; a selection its lines, the one it ends at the start of left out', () => {
  expect(linesOf(5, 5, lineAt)).toBeNull()
  expect(linesOf(1, 2, lineAt)).toEqual({ start: 1, end: 1 })
  expect(linesOf(0, 9, lineAt)).toEqual({ start: 1, end: 3 })
  expect(linesOf(0, 8, lineAt)).toEqual({ start: 1, end: 2 })
})

test('the chat is told the file by its whole path and its name, with the lines selected', () => {
  expect(activeEditor('/work/shop/', 'src/cart.ts', { start: 2, end: 4 })).toEqual({
    path: '/work/shop/src/cart.ts',
    label: 'cart.ts',
    language: '',
    selection: { start: 2, end: 4 },
  })
})

test('a terminal in front is told to the chat by the name its tab shows', () => {
  const names = new Map([
    ['t1', 'zsh'],
    ['t2', 'zsh 2'],
  ])
  expect(terminalSight('t2', names)).toEqual({ kind: 'terminal', terminal: 'zsh 2' })
  expect(terminalSight('gone', names)).toEqual({ kind: 'terminal', terminal: 'Terminal' })
})
