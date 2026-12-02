/**
 * The `@` list's levels: drilling pushes, back pops, a crumb jumps back, a new token resets; what
 * a key does to a row (attach or open its level); and which path the breadcrumb shows.
 */
import { expect, test } from 'bun:test'

import type { ContextRef } from '@localix-code/contracts'

import { currentScope, moveLevels, rowAction, shownCrumbs } from '../src/composer/mention-levels.ts'

const git = { scope: 'git', label: 'Git' }
const commits = { scope: 'git/commits:/w', label: 'Commits' }

test('drill pushes, back pops, and the scope asked for is the last level', () => {
  const one = moveLevels([], { type: 'drill', crumb: git })
  const two = moveLevels(one, { type: 'drill', crumb: commits })
  expect(two).toEqual([git, commits])
  expect(currentScope(two)).toBe('git/commits:/w')
  expect(moveLevels(two, { type: 'back' })).toEqual([git])
  expect(currentScope(moveLevels(one, { type: 'back' }))).toBeNull()
  expect(moveLevels([], { type: 'back' })).toEqual([])
})

test('a crumb jumps back to its level; the top and a reset empty the path', () => {
  const two = [git, commits]
  expect(moveLevels(two, { type: 'jump', scope: 'git' })).toEqual([git])
  expect(moveLevels(two, { type: 'jump', scope: null })).toEqual([])
  expect(moveLevels(two, { type: 'jump', scope: 'elsewhere' })).toBe(two)
  expect(moveLevels(two, { type: 'reset' })).toEqual([])
})

const file: ContextRef = { kind: 'file', path: '/w/a.ts', lines: null }
const folder: ContextRef = { kind: 'folder', path: '/w/src' }

test('Enter attaches a ref, or opens the level of a row that has none; → only opens', () => {
  expect(rowAction({ ref: file, scope: null }, 'accept')).toBe('attach')
  expect(rowAction({ ref: file, scope: null }, 'open')).toBeNull()
  expect(rowAction({ ref: null, scope: 'git' }, 'accept')).toBe('drill')
  expect(rowAction({ ref: null, scope: 'git' }, 'open')).toBe('drill')
  expect(rowAction({ ref: folder, scope: 'dir:/w/src' }, 'accept')).toBe('attach')
  expect(rowAction({ ref: folder, scope: 'dir:/w/src' }, 'open')).toBe('drill')
  expect(rowAction({ ref: null, scope: null }, 'accept')).toBeNull()
})

test("the breadcrumb takes the host's names for the level shown, else the path as drilled", () => {
  const top = { scope: null, label: '@' }
  const named = [top, { scope: 'git', label: 'Git' }, { scope: 'git/commits:/w', label: 'atlas' }]
  expect(shownCrumbs([git, commits], named)).toEqual(named.slice(1))
  expect(shownCrumbs([git, commits], [top, git])).toEqual([git, commits])
  expect(shownCrumbs([], [top])).toEqual([])
})
