/**
 * A change's sheet under a finger: the row's own actions, the dangerous one apart under a line
 * and marked as such, an operation off while Git is busy (opening the file never).
 */
import { expect, test } from 'bun:test'

import type { Row } from '@localix-code/view/git'

import { sheetEntries } from '../src/git/row-sheet.tsx'

const file = (group: 'changes' | 'staged'): Row =>
  ({
    kind: 'file',
    key: `${group}:a.ts`,
    depth: 2,
    group,
    folder: null,
    entry: { path: 'a.ts', status: 'M', added: 1, removed: 1, picture: null },
  }) as unknown as Row

test('a changed file: Open File and Stage, then Discard apart and marked dangerous', () => {
  const rows = sheetEntries(file('changes'), false)
  expect(rows.map((row) => [row.label, row.danger ?? false, row.divided ?? false])).toEqual([
    ['Open File', false, false],
    ['Stage Changes', false, false],
    ['Discard Changes', true, true],
  ])
})

test('a staged file has nothing dangerous to set apart', () => {
  expect(sheetEntries(file('staged'), false).map((row) => row.label)).toEqual([
    'Open File',
    'Unstage Changes',
  ])
})

test('while Git is busy only Open File may be picked', () => {
  expect(sheetEntries(file('changes'), true).map((row) => row.disabled)).toEqual([
    false,
    true,
    true,
  ])
})
