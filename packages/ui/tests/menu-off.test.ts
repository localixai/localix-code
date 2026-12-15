/**
 * A menu bar greys what does nothing now: an item with no act here, and one whose act says it would
 * do nothing (Zoom Pane over a pane alone, Find with nothing that finds holding the keys); every
 * other item stays able.
 */
import { expect, test } from 'bun:test'

import { offOf } from '../src/workspace/menu-off.ts'
import { WORKSPACE_KEYS } from '../src/workspace/key-table.ts'

test('an item with no act, or whose act would do nothing, is greyed; the rest are not', () => {
  const all = Object.fromEntries(WORKSPACE_KEYS.map((key) => [key.id, () => undefined]))
  const { 'open-folder': _, ...acts } = all
  const off = offOf(acts, {
    zoom: () => false,
    'split-right': () => true,
    'find-text': () => false,
  })
  expect(off).toEqual(['open-folder', 'zoom', 'find-text'])
})
