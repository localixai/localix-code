/**
 * The menu of an entry of the Files tree, as the desktop's tree offers it
 * (`apps/desktop/src/browser/host_tree.rs`, its test): what a folder or a file can do, its place
 * and name, its path copied; the project's own folder neither renamed nor thrown away. What only
 * a desktop can do (reveal it, open it in another app) is not offered in a page.
 */
import { describe, expect, test } from 'bun:test'

import { entryMenu, MENU_WORDS } from '../src/files/entry-menu.ts'

const titles = (path: string, folder: boolean) =>
  entryMenu(path, folder).map((group) => group.map((item) => MENU_WORDS[item]))

describe('an entry’s menu', () => {
  test('a folder makes entries in it, is named anew or thrown away, and copies its path', () => {
    expect(titles('src', true)).toEqual([
      ['New File…', 'New Folder…'],
      ['Rename…', 'Move to Trash'],
      ['Copy Path', 'Copy Relative Path'],
    ])
  })

  test('a file opens', () => {
    expect(titles('site/Index.HTML', false)).toEqual([
      ['Open'],
      ['Rename…', 'Move to Trash'],
      ['Copy Path', 'Copy Relative Path'],
    ])
  })

  test('the project’s folder is the project: no path under itself, never renamed or trashed', () => {
    expect(titles('', true)).toEqual([['New File…', 'New Folder…'], ['Copy Path']])
  })
})
