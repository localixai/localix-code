/**
 * A tab's menu: a terminal in its place, the Finder where the host shows one, then Close Tab, Close
 * Other Tabs while there are others, and Close Tabs to the Right while there are tabs to its right.
 */
import { expect, test } from 'bun:test'

import { tabMenu } from '../src/workspace/tab-menu.tsx'

const KEYS = ['file:a.ts', 'terminal:t1', 'file:b.ts']

test('a tab in the middle of the row closes the others and those to its right', () => {
  expect(tabMenu(KEYS, 'terminal:t1', { reveal: true })).toEqual([
    ['new-terminal', 'reveal'],
    ['close', 'close-others', 'close-right'],
  ])
})

test('the last tab has none to its right; a tab alone closes only itself', () => {
  expect(tabMenu(KEYS, 'file:b.ts', { reveal: true })[1]).toEqual(['close', 'close-others'])
  expect(tabMenu(['file:a.ts'], 'file:a.ts', { reveal: true })[1]).toEqual(['close'])
})

test('where the host shows nothing in the Finder, it is not offered', () => {
  expect(tabMenu(KEYS, 'file:a.ts', {})[0]).toEqual(['new-terminal'])
})

test('a tab beside the one in front opens in Split View; a split tab gives up its pane', () => {
  expect(tabMenu(KEYS, 'file:a.ts', {}, 'beside')).toEqual([
    ['new-terminal'],
    ['split-view'],
    ['close', 'close-others', 'close-right'],
  ])
  expect(tabMenu(KEYS, 'file:a.ts', {}, 'in')[1]).toEqual(['pane-out'])
})

test('a remote file tab offers Download in its first group', () => {
  expect(tabMenu(KEYS, 'file:a.ts', { download: true })[0]).toEqual(['new-terminal', 'download'])
})
