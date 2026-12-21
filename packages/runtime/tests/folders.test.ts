/**
 * Choosing a folder to open as a project: a folder's subfolders as localixd lists them (hidden
 * ones and the ones nobody opens left out, by name), the crumbs from the system's root down to
 * it, and a folder's name and the folder above it.
 */
import { describe, expect, test } from 'bun:test'

import type { SessionRow } from '@localix-code/contracts'

import {
  folderBrowser,
  chatFolders,
  commonFolder,
  folderCrumbs,
  folderName,
  parentFolder,
  shownEntries,
  subfolders,
} from '../src/folders.ts'

describe('choosing a folder', () => {
  test("a listing's folders, by name; files, hidden folders and dependencies left out", () => {
    const answer = {
      entries: [
        { name: 'zeta', kind: 'dir' },
        { name: 'notes.md', kind: 'file' },
        { name: '.git', kind: 'dir' },
        { name: 'node_modules', kind: 'dir' },
        { name: 'Alpha', kind: 'dir' },
        { name: 'shortcut', kind: 'link' },
      ],
    }
    expect(subfolders('/root', answer)).toEqual([
      { name: 'Alpha', path: '/root/Alpha' },
      { name: 'zeta', path: '/root/zeta' },
    ])
    expect(subfolders('/', { entries: [{ name: 'root', kind: 'dir' }] })).toEqual([
      { name: 'root', path: '/root' },
    ])
    expect(subfolders('/root', null)).toEqual([])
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

const row = (cwd: string) => ({ cwd }) as SessionRow

describe("a server's chats", () => {
  test('the folders of the chats, the open project first, each once', () => {
    expect(chatFolders('/root', [row('/root/app'), row('/root'), row('/root/app')])).toEqual([
      '/root',
      '/root/app',
    ])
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
  const answer = {
    entries: [
      { name: 'zeta', kind: 'dir' },
      { name: 'notes.md', kind: 'file' },
      { name: '.env', kind: 'file' },
      { name: '.git', kind: 'dir' },
      { name: 'node_modules', kind: 'dir' },
      { name: 'Alpha', kind: 'dir' },
      { name: 'README.md', kind: 'file' },
    ],
    truncated: true,
  }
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
