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

test('a project collection starts at its own root and has no steps above it', () => {
  const view = folderBrowser(async () => {
    throw Error('no I/O needed')
  }, '/private/fixture')
  expect(view.steps('/private/fixture/alpha/src')).toEqual([
    { name: 'Projects', path: '/private/fixture' },
    { name: 'alpha', path: '/private/fixture/alpha' },
    { name: 'src', path: '/private/fixture/alpha/src' },
  ])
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
