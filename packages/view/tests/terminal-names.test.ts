/**
 * A terminal's name as a person reads it: the program in front, else `Terminal`; two of the same
 * name told apart by their order, so a chip's name finds the terminal its tab shows.
 */
import { expect, test } from 'bun:test'

import { terminalNames } from '../src/terminal.ts'

test('a terminal is named by its program, else Terminal; a name two share is numbered after the first', () => {
  const names = terminalNames([
    { id: 'a', program: 'zsh' },
    { id: 'b', program: 'npm' },
    { id: 'c', program: 'zsh' },
    { id: 'd', program: null },
    { id: 'e', program: null },
  ])
  expect([...names]).toEqual([
    ['a', 'zsh'],
    ['b', 'npm'],
    ['c', 'zsh 2'],
    ['d', 'Terminal'],
    ['e', 'Terminal 2'],
  ])
})
