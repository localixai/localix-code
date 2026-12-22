/**
 * Choosing a folder to open as a project: a folder's subfolders as localixd lists them (hidden
 * ones and the ones nobody opens left out, by name), the crumbs from the system's root down to
 * it, and a folder's name and the folder above it.
 */
import type { FilesListResult } from '@localix-ai/localixd-sdk'
import { describe, expect, test } from 'bun:test'

import {
  folderBrowser,
  commonFolder,
  folderCrumbs,
  folderName,
  parentFolder,
  shownEntries,
  subfolders,
} from '../src/folders.ts'

/** A `files/list` answer of `entries`, each its name and kind, a link with what it leads to. */
const answered = (
  entries: readonly { readonly name: string; readonly kind: string; readonly target?: string }[],
  truncated = false,
): FilesListResult => ({
  entries: entries.map((entry) => ({ ...entry, modified: 1 })),
  truncated,
})

describe('choosing a folder', () => {
  test("a listing's folders, by name; files, hidden folders and dependencies left out", () => {
    const answer = answered([
      { name: 'zeta', kind: 'dir' },
      { name: 'notes.md', kind: 'file' },
      { name: '.git', kind: 'dir' },
      { name: 'node_modules', kind: 'dir' },
      { name: 'Alpha', kind: 'dir' },
      { name: 'shortcut', kind: 'link' },
    ])
    expect(subfolders('/root', answer)).toEqual([
      { name: 'Alpha', path: '/root/Alpha' },
      { name: 'zeta', path: '/root/zeta' },
    ])
    expect(subfolders('/', answered([{ name: 'root', kind: 'dir' }]))).toEqual([
      { name: 'root', path: '/root' },
    ])
    expect(subfolders('/root', answered([]))).toEqual([])
  })

  test('a link to a folder is a folder to choose; one to a file, or to nothing, is not', () => {
    const answer = answered([
      { name: 'work', kind: 'link', target: 'dir' },
      { name: 'notes', kind: 'link', target: 'file' },
      { name: 'gone', kind: 'link' },
      { name: 'api', kind: 'dir' },
    ])
    expect(subfolders('/root', answer)).toEqual([
      { name: 'api', path: '/root/api' },
      { name: 'work', path: '/root/work' },
    ])
    // The tree of where the person works draws it as a folder too, among the folders.
    expect(shownEntries(answer).entries?.map(({ name, kind }) => [name, kind])).toEqual([
      ['api', 'dir'],
      ['work', 'dir'],
      ['gone', 'link'],
      ['notes', 'link'],
    ])
  })

  test('crumbs from the root down, each leading to its folder', () => {
    expect(folderCrumbs('/root/work/shop')).toEqual([
      { name: '/', path: '/' },
      { name: 'root', path: '/root' },
      { name: 'work', path: '/root/work' },
      { name: 'shop', path: '/root/work/shop' },
    ])
    expect(folderCrumbs('/')).toEqual([{ name: '/', path: '/' }])
  })

  test("a folder's name and the one above it; the root has none above", () => {
    expect(folderName('/root/shop/')).toBe('shop')
    expect(folderName('/')).toBe('/')
    expect(parentFolder('/root/shop')).toBe('/root')
    expect(parentFolder('/root')).toBe('/')
    expect(parentFolder('/')).toBeNull()
  })
})

test('the steps are the folder’s real path, the home folder said as ~', () => {
  const view = folderBrowser(async () => {
    throw Error('no I/O needed')
  }, '/Users/me')
  expect(view.steps('/Users/me/work/app')).toEqual([
    { name: '~', path: '/Users/me' },
    { name: 'work', path: '/Users/me/work' },
    { name: 'app', path: '/Users/me/work/app' },
  ])
  expect(view.steps('/Users/me')).toEqual([{ name: '~', path: '/Users/me' }])
  // Outside the home, and with no home known, the whole path from the root.
  expect(view.steps('/opt/tool')).toEqual(folderCrumbs('/opt/tool'))
  expect(view.steps('/Users/meet')).toEqual(folderCrumbs('/Users/meet'))
  const homeless = folderBrowser(async () => {
    throw Error('no I/O needed')
  })
  expect(homeless.steps('/Users/me/work')).toEqual(folderCrumbs('/Users/me/work'))
})

test('the folder browser of a machine whose home is not known starts beside its projects', () => {
  expect(commonFolder([])).toBeNull()
  expect(commonFolder(['/Users/me/work/app'])).toBe('/Users/me/work/app')
  expect(commonFolder(['/Users/me/work/app', '/Users/me/work/api/', '/Users/me/notes'])).toBe(
    '/Users/me',
  )
  expect(commonFolder(['/Users/me/app', '/opt/tool'])).toBe('/')
  expect(commonFolder(['/Users/me/app', '/Users/me/apple'])).toBe('/Users/me')
})

test("a folder's tree: folders first, then files, each by name; hidden entries and dependencies left out", () => {
  const answer = answered(
    [
      { name: 'zeta', kind: 'dir' },
      { name: 'notes.md', kind: 'file' },
      { name: '.env', kind: 'file' },
      { name: '.git', kind: 'dir' },
      { name: 'node_modules', kind: 'dir' },
      { name: 'Alpha', kind: 'dir' },
      { name: 'README.md', kind: 'file' },
    ],
    true,
  )
  const shown = shownEntries(answer)
  expect(shown.entries?.map((entry) => entry.name)).toEqual([
    'Alpha',
    'zeta',
    'notes.md',
    'README.md',
  ])
  expect(shown.truncated).toBe(true)
  expect(shown.failed).toBe(false)
})
