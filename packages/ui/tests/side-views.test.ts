/**
 * The side offers only the views that have something to show: Git only for a repository, Files
 * and Git only with a project open; a chosen view no longer offered shows as Sessions.
 */
import { expect, test } from 'bun:test'

import { shownView, sideViews } from '../src/workspace/side.tsx'

const repo = { path: '/work/app', repo: true }
const plain = { path: '/work/notes', repo: false }

test('with no project open, the side offers Sessions alone', () => {
  expect(sideViews('', [repo, plain])).toEqual(['sessions'])
})

test('a project that is no repository offers no Git', () => {
  expect(sideViews('/work/notes', [repo, plain])).toEqual(['sessions', 'files'])
})

test('a repository, or a project not listed yet, offers all three', () => {
  expect(sideViews('/work/app', [repo, plain])).toEqual(['sessions', 'files', 'git'])
  expect(sideViews('/work/new', [repo])).toEqual(['sessions', 'files', 'git'])
})

test('a chosen view that is not offered shows as Sessions', () => {
  expect(shownView('git', ['sessions', 'files'])).toBe('sessions')
  expect(shownView('files', ['sessions', 'files'])).toBe('files')
})
