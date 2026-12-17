/**
 * Flattening the Files tree: single-child expanded folder chains compact into one row so deep
 * Android/Java-style hierarchies do not eat the drawer width, while edits, truncation, and
 * active filters stop compaction cleanly.
 */
import { expect, test } from 'bun:test'

import type { FileEntry } from '../src/files/shapes.ts'
import type { FolderState } from '../src/files/tree-rows.ts'
import { flattenTree, isEntryRow } from '../src/files/tree-rows.ts'
import { treeFilter } from '../src/files/tree-filter.ts'

const dir = (name: string): FileEntry => ({ name, kind: 'dir' })
const file = (name: string): FileEntry => ({ name, kind: 'file' })
const folder = (entries: readonly FileEntry[], truncated = false): FolderState => ({
  entries,
  truncated,
  failed: false,
})

const DEEP_FOLDERS: Readonly<Record<string, FolderState>> = {
  '': folder([dir('outputs')]),
  outputs: folder([dir('apk')]),
  'outputs/apk': folder([dir('universal')]),
  'outputs/apk/universal': folder([dir('release')]),
  'outputs/apk/universal/release': folder([file('Localix-Code.apk'), file('output-metadata.json')]),
}

test('compacts an expanded single-child folder chain into one row and keeps files at depth 1', () => {
  const rows = flattenTree({
    folders: DEEP_FOLDERS,
    expanded: new Set([
      'outputs',
      'outputs/apk',
      'outputs/apk/universal',
      'outputs/apk/universal/release',
    ]),
    edit: null,
    filter: null,
  }).filter(isEntryRow)

  expect(rows.map((row) => ({ path: row.path, depth: row.depth, open: row.open }))).toEqual([
    { path: 'outputs/apk/universal/release', depth: 0, open: true },
    { path: 'outputs/apk/universal/release/Localix-Code.apk', depth: 1, open: false },
    { path: 'outputs/apk/universal/release/output-metadata.json', depth: 1, open: false },
  ])
  expect(rows[0]?.segments).toEqual(['outputs', 'apk', 'universal', 'release'])
  expect(rows[0]?.compactPaths).toEqual([
    'outputs',
    'outputs/apk',
    'outputs/apk/universal',
    'outputs/apk/universal/release',
  ])
})

test('stops compacting at a closed leaf so tapping opens the next folder in the chain', () => {
  const rows = flattenTree({
    folders: DEEP_FOLDERS,
    expanded: new Set(['outputs', 'outputs/apk']),
    edit: null,
    filter: null,
  }).filter(isEntryRow)

  expect(rows).toHaveLength(1)
  expect(rows[0]?.path).toBe('outputs/apk/universal')
  expect(rows[0]?.open).toBe(false)
  expect(rows[0]?.segments).toEqual(['outputs', 'apk', 'universal'])
})

test('does not compact past a folder being renamed or having a new entry created', () => {
  const rows = flattenTree({
    folders: DEEP_FOLDERS,
    expanded: new Set(['outputs', 'outputs/apk']),
    edit: { dir: 'outputs', folder: true, from: 'outputs/apk' },
    filter: null,
  })

  const [first, second] = rows
  expect(rows).toHaveLength(2)
  expect(first !== undefined && isEntryRow(first) && first.path).toBe('outputs')
  expect(second !== undefined && 'edit' in second && second.edit.from).toBe('outputs/apk')
})

test('disables compaction while a filter is active so matching paths stay explicit', () => {
  const filter = treeFilter(DEEP_FOLDERS, 'Localix')
  const rows = flattenTree({
    folders: DEEP_FOLDERS,
    expanded: new Set(['outputs', 'outputs/apk', 'outputs/apk/universal']),
    edit: null,
    filter,
  }).filter(isEntryRow)

  expect(rows.map((row) => row.path)).toEqual([
    'outputs',
    'outputs/apk',
    'outputs/apk/universal',
    'outputs/apk/universal/release',
    'outputs/apk/universal/release/Localix-Code.apk',
  ])
  expect(rows.every((row) => row.segments === undefined)).toBe(true)
})
