/**
 * The catalogue's groups hold everything once: every story of the fixtures in a screens' group
 * of its own (none left in Other), every entry its own id and address, and the groups in the
 * order the catalogue lists them.
 */
import { STORY_NAMES, TERMINAL_STATE_NAMES } from '@localix-code/fixtures'
import { expect, test } from 'bun:test'

import { ENTRIES, GROUPS } from '../src/entries.ts'

test('every story is in a group of its own, none left in Other', () => {
  const stories = ENTRIES.filter((entry) => entry.id.startsWith('story:'))
  expect(stories.map((entry) => entry.id.slice('story:'.length)).toSorted()).toEqual(
    STORY_NAMES.toSorted(),
  )
  expect(GROUPS).not.toContain('Screens · Other')
})

test('each entry is once, with an address of its own', () => {
  expect(new Set(ENTRIES.map((entry) => entry.id)).size).toBe(ENTRIES.length)
  expect(new Set(ENTRIES.map((entry) => entry.src)).size).toBe(ENTRIES.length)
  expect(ENTRIES.filter((entry) => entry.group === 'Terminal')).toHaveLength(
    TERMINAL_STATE_NAMES.length,
  )
})

test('the groups run from the foundations to the screens', () => {
  expect(GROUPS.slice(0, 15)).toEqual([
    'Foundations',
    'Primitives',
    'Dialogs · Stories',
    'Dialogs · Flows',
    'Dialogs · Questions',
    'Signing in',
    'First start',
    'Terminal',
    'Editor',
    'Web page',
    'Device',
    'Over other apps',
    'Voice',
    'Toast',
    'Window',
  ])
  expect(GROUPS.slice(15).every((group) => group.startsWith('Screens · '))).toBe(true)
})
