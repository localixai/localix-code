/**
 * Paths as the list reads them: which chats lie in the workspace, names and relative paths.
 */
import { expect, test } from 'bun:test'

import { basename, inFolders, matchesQuery, relativeTo } from '../src/lib/paths.ts'

test('a chat is in the workspace when its folder is one of the folders or lies inside one', () => {
  const folders = ['/w/atlas', '/w/site/']
  expect(inFolders('/w/atlas', folders)).toBe(true)
  expect(inFolders('/w/atlas/packages/core', folders)).toBe(true)
  expect(inFolders('/w/site', folders)).toBe(true)
  expect(inFolders('/w/atlas-old', folders)).toBe(false)
  expect(inFolders('/w', folders)).toBe(false)
  expect(inFolders('C:\\w\\app\\src', ['C:\\w\\app'])).toBe(true)
  expect(inFolders('/w/atlas', [])).toBe(false)
})

test('names and relative paths', () => {
  expect(basename('/w/src/app.ts')).toBe('app.ts')
  expect(relativeTo('/w/src/app.ts', '/w/')).toBe('src/app.ts')
  expect(relativeTo('/elsewhere/a.ts', '/w')).toBe('/elsewhere/a.ts')
})

test('a query matches when every word is somewhere in the fields', () => {
  expect(matchesQuery('retry sync', 'Make the sync retry back off', '/w')).toBe(true)
  expect(matchesQuery('retry css', 'Make the sync retry back off', '/w')).toBe(false)
  expect(matchesQuery('  ', 'anything')).toBe(true)
})
