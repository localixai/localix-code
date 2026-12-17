/**
 * The menu of an entry of the Files tree (ported from the former Mac app's tests, branch
 * `archive/old-apps`, `apps/desktop/src/browser/host_tree.rs`): what a folder or a file can do, its
 * place and name, its path copied; the project's own folder neither renamed nor thrown away. What
 * only a computer's app can do (show it in the Finder, open it in another app, a terminal there) is
 * offered only where the host gives it.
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

  test('a picture written as text (an svg) opens drawn, with its text a second way', () => {
    expect(titles('art/Logo.SVG', false)[0]).toEqual(['Open', 'Open as Text'])
    expect(withAll('art/logo.svg', false)[0]).toEqual([
      'Open',
      'Open as Text',
      'Open in Default App',
    ])
    expect(titles('art/logo.png', false)[0]).toEqual(['Open'])
  })

  test('the project’s folder is the project: no path under itself, never renamed or trashed', () => {
    expect(titles('', true)).toEqual([['New File…', 'New Folder…'], ['Copy Path']])
  })
})

/** Every way a host may give: this Mac's app gives them all. */
const ALL = new Set(['open-project', 'new-terminal', 'reveal', 'open-outside', 'give'] as const)
const withAll = (path: string, folder: boolean) =>
  entryMenu(path, folder, ALL).map((group) => group.map((item) => MENU_WORDS[item]))

describe('an entry’s menu where the host gives more: Finder, another app, a terminal there', () => {
  test('a folder opens as a project or a terminal there, and is shown in the Finder', () => {
    expect(withAll('src', true)).toEqual([
      ['New File…', 'New Folder…'],
      ['Open as Project', 'New Terminal Here'],
      ['Show in Finder', 'Rename…', 'Move to Trash'],
      ['Insert Path in Terminal'],
      ['Copy Path', 'Copy Relative Path'],
    ])
  })

  test('a file opens here or in its default app', () => {
    expect(withAll('a.ts', false)).toEqual([
      ['Open', 'Open in Default App'],
      ['Show in Finder', 'Rename…', 'Move to Trash'],
      ['Insert Path in Terminal'],
      ['Copy Path', 'Copy Relative Path'],
    ])
  })

  test('the project’s folder is already the project', () => {
    expect(withAll('', true)).toEqual([
      ['New File…', 'New Folder…'],
      ['New Terminal Here'],
      ['Show in Finder'],
      ['Insert Path in Terminal'],
      ['Copy Path'],
    ])
  })

  test('remote files offer Download while folders do not', () => {
    const remote = new Set(['download', 'new-terminal'] as const)
    expect(
      entryMenu('build/app.apk', false, remote).map((group) =>
        group.map((item) => MENU_WORDS[item]),
      )[0],
    ).toEqual(['Open', 'Download'])
    expect(
      entryMenu('build', true, remote).map((group) => group.map((item) => MENU_WORDS[item]))[0],
    ).toEqual(['New File…', 'New Folder…'])
  })
})
