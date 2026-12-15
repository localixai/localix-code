/**
 * A terminal key on its way to the daemon (`terminals/input`): the modifiers held, and Option as
 * Meta only when the person's setting made it so; absent, Option types its character; the wheel
 * over a cell, which the daemon gives the program or turns into moving the view.
 */
import { expect, test } from 'bun:test'

import { keyOf } from '../src/terminal-wire.ts'

test('the daemon is told Option is Meta only when it is', () => {
  const mods = { shift: false, ctrl: false, alt: true, meta: false }
  const typed = { type: 'key', code: 'KeyF', text: 'ƒ', mods } as const
  expect(keyOf({ ...typed, optionMeta: true })).toEqual({
    type: 'key',
    code: 'KeyF',
    text: 'ƒ',
    mods: { alt: true },
    optionMeta: true,
  })
  expect(keyOf({ ...typed, optionMeta: false })).toEqual({
    type: 'key',
    code: 'KeyF',
    text: 'ƒ',
    mods: { alt: true },
  })
})

test('the wheel goes to the daemon by rows, over the cell it turned on', () => {
  expect(keyOf({ type: 'wheel', by: -3, x: 4, y: 10 })).toEqual({
    type: 'wheel',
    by: -3,
    x: 4,
    y: 10,
  })
})
