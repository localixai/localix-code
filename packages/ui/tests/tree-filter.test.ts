/**
 * The Files tree's filter over the folders read so far: a match is drawn with the folders above
 * it opened; a folder whose name matched shows what is read under it; no query is no filter.
 */
import { expect, test } from 'bun:test'

import { treeFilter } from '../src/files/tree-filter.ts'
import { flattenTree, isEntryRow } from '../src/files/tree-rows.ts'

const dirs = (...names: string[]) => ({
  entries: names.map((name) => ({ name, kind: 'dir' })),
  truncated: false,
  failed: false,
})
const folders = {
  '': dirs('Documents', 'Downloads'),
  Documents: dirs('localixai', 'notes'),
  'Documents/localixai': dirs('localix-code', 'flowdown'),
}

test('a match deep down is drawn with the folders above it, which open', () => {
  const filter = treeFilter(folders, 'flowd')
  expect([...(filter?.visible ?? [])].toSorted()).toEqual([
    'Documents',
    'Documents/localixai',
    'Documents/localixai/flowdown',
  ])
  expect([...(filter?.expand ?? [])].toSorted()).toEqual(['Documents', 'Documents/localixai'])
})

test('a folder whose name matched shows everything read under it, in case and accents alike', () => {
  const rows = flattenTree({
    folders,
    expanded: new Set(['Documents/localixai']),
    edit: null,
    filter: treeFilter(folders, 'LOCALIXAI'),
  })
  expect(rows.filter(isEntryRow).map((row) => row.path)).toEqual([
    'Documents',
    'Documents/localixai',
    'Documents/localixai/localix-code',
    'Documents/localixai/flowdown',
  ])
})

test('an empty query is no filter', () => {
  expect(treeFilter(folders, '  ')).toBeNull()
})
