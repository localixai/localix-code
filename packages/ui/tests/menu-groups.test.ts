/**
 * The app's menus from the one shortcut table: each group a menu in the table's order with the
 * chords in effect (a chord the person changed, one taken off), and an item picked doing what
 * its key does in the workspace on the screen.
 */
import { afterEach, expect, test } from 'bun:test'

import { menuGroups } from '../src/workspace/menu-groups.ts'
import { isAnywhere, WORKSPACE_KEYS } from '../src/workspace/key-table.ts'
import { bindings, bindKey, resetKeys } from '../src/workspace/shortcuts.ts'
import { menuFired } from '../src/workspace/use-workspace-keys.ts'

afterEach(() => resetKeys())

test('each group of the table is a menu, in its order, with every shortcut once', () => {
  const groups = menuGroups(bindings())
  expect(groups.map((group) => group.title)).toEqual([
    'Project',
    'Tabs',
    'Pane',
    'Edit',
    'Window',
    'Localix Code',
  ])
  expect(groups.flatMap((group) => group.items).length).toBe(
    WORKSPACE_KEYS.filter((key) => !isAnywhere(key)).length,
  )
  expect(groups.at(-1)?.items).toEqual([
    { id: 'settings', title: 'Settings…', keys: 'cmd+,' },
    { id: 'quit', title: 'Quit Localix Code', keys: 'cmd+q' },
  ])
  // Minimize is the Window menu's, New Session the Tabs', as the shortcut table groups them.
  const window = groups.find((group) => group.title === 'Window')
  expect(window?.items.at(-1)).toEqual({ id: 'collapse', title: 'Minimize', keys: 'cmd+m' })
  const tabs = groups.find((group) => group.title === 'Tabs')
  expect(tabs?.items).toContainEqual({
    id: 'new-work-session',
    title: 'New Session',
    keys: 'cmd+alt+n',
  })
  expect(tabs?.items.map((item) => item.id)).not.toContain('new-chat-pane')
})

test('the menus carry the chords in effect: the person’s, and none where taken off', () => {
  bindKey('search', 'cmd+shift+p')
  bindKey('sidebar', null)
  const items = menuGroups(bindings()).flatMap((group) => group.items)
  expect(items.find((item) => item.id === 'search')?.keys).toBe('cmd+shift+p')
  expect(items.find((item) => item.id === 'sidebar')?.keys).toBeNull()
})

test('an item picked with no workspace on the screen does nothing', () => {
  expect(() => menuFired('settings')).not.toThrow()
  expect(() => menuFired('tab-place:3')).not.toThrow()
})
