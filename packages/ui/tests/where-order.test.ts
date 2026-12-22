/** The order of a computer's projects: the open one, the computer's own order, temporary ones last. */
import { expect, test } from 'bun:test'

import type { ProjectRow } from '@localix-code/contracts'

import { isTemporary } from '../src/lib/paths.ts'
import { whereOrder } from '../src/workspace/where-projects.tsx'

const row = (path: string, pinned = false): ProjectRow => ({
  path,
  name: path.split('/').at(-1) ?? path,
  pinned,
  openedAt: 0,
  repo: false,
})
const order = (folder: string, rows: readonly ProjectRow[]) =>
  whereOrder(folder, rows).map((each) => each.path)

test('a project in a temporary folder comes after every other', () => {
  const rows = [row('/private/tmp/try'), row('/Users/a/app'), row('/Users/a/site')]
  expect(order('/Users/a/site', rows)).toEqual([
    '/Users/a/site',
    '/Users/a/app',
    '/private/tmp/try',
  ])
})

test('a temporary one that is open or pinned keeps its place', () => {
  const rows = [row('/tmp/kept', true), row('/Users/a/app'), row('/tmp/open')]
  expect(order('/tmp/open', rows)).toEqual(['/tmp/open', '/tmp/kept', '/Users/a/app'])
})

test('a temporary folder is told on every system, and a like name is not one', () => {
  const temporary = ['/tmp/x', '/var/folders/a/b', 'C:\\Users\\a\\AppData\\Local\\Temp\\x']
  expect(temporary.map(isTemporary)).toEqual([true, true, true])
  expect(['/Users/a/tmp/x', '/tmpfiles/x', '/home/a/app'].map(isTemporary)).toEqual([
    false,
    false,
    false,
  ])
})
