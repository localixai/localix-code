/**
 * The Files tree's choice: a press chooses one, ⌘ adds or takes one away, ⇧ chooses a run; a
 * drag of a chosen row takes every chosen entry, a folder's own entries left with it.
 */
import { expect, test } from 'bun:test'

import { choosingOnly, draggedPaths, NO_PICK, pressed } from '../src/files/tree-pick.ts'

const ORDER = ['src', 'src/a.ts', 'src/b.ts', 'lib', 'README.md']
const plain = { meta: false, shift: false }
const meta = { meta: true, shift: false }
const shift = { meta: false, shift: true }

test('a press chooses one; ⌘ adds and takes away; ⇧ runs from the last pressed', () => {
  const one = pressed(NO_PICK, 'src/a.ts', plain, ORDER)
  expect([...one.chosen]).toEqual(['src/a.ts'])
  const two = pressed(one, 'README.md', meta, ORDER)
  expect([...two.chosen]).toEqual(['src/a.ts', 'README.md'])
  expect([...pressed(two, 'src/a.ts', meta, ORDER).chosen]).toEqual(['README.md'])
  const run = pressed(one, 'lib', shift, ORDER)
  expect([...run.chosen]).toEqual(['src/a.ts', 'src/b.ts', 'lib'])
  expect([...pressed(run, 'src', shift, ORDER).chosen]).toEqual(['src', 'src/a.ts'])
  expect(choosingOnly(meta) && choosingOnly(shift) && !choosingOnly(plain)).toBe(true)
})

test('a drag takes the choice when it starts on a chosen row, else the row alone', () => {
  const pick = { chosen: new Set(['src', 'src/a.ts', 'README.md']), anchor: 'src' }
  expect(draggedPaths(pick, 'README.md')).toEqual(['src', 'README.md'])
  expect(draggedPaths(pick, 'lib')).toEqual(['lib'])
  expect(draggedPaths(pressed(NO_PICK, 'lib', plain, ORDER), 'lib')).toEqual(['lib'])
})
