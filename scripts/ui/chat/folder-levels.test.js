//! The @ list's levels move as a person drills in and back, and rows act by their kind.
import { expect, test } from 'bun:test'
import { COMMITS, crumbsOf, levelRows, marks, moveLevels, rowAction, rowOf } from './folder-levels'

test('opening, going back and jumping move along the folders opened', () => {
  let levels = moveLevels([], { type: 'open', path: 'src/' })
  levels = moveLevels(levels, { type: 'open', path: 'src/ui' })
  expect(levels).toEqual(['src', 'src/ui'])
  expect(crumbsOf(levels)).toEqual([{ label: '@', at: -1 }, { label: 'src', at: 0 }, { label: 'ui', at: 1 }])
  expect(moveLevels(levels, { type: 'back' })).toEqual(['src'])
  expect(moveLevels(levels, { type: 'jump', at: 0 })).toEqual(['src'])
  expect(moveLevels(levels, { type: 'jump', at: -1 })).toEqual([])
  expect(moveLevels(levels, { type: 'reset' })).toEqual([])
  expect(crumbsOf([])).toEqual([{ label: '@', at: -1 }])
})

test('a file is attached by any key; a folder opens by Return, → or a click and is attached by Tab', () => {
  const file = { kind: 'file' }
  const folder = { kind: 'dir' }
  expect(['Enter', 'Tab', 'click'].map((key) => rowAction(file, key))).toEqual(['attach', 'attach', 'attach'])
  expect(rowAction(file, 'ArrowRight')).toBeNull()
  expect(['Enter', 'ArrowRight', 'click', 'Tab'].map((key) => rowAction(folder, key)))
    .toEqual(['open', 'open', 'open', 'attach'])
})

test('the matched letters are bold: the run when the name holds it, else each in order', () => {
  expect(marks('reports', 're')).toEqual([['re', true], ['ports', false]])
  expect(marks('composer.jsx', 'src/cmp')).toEqual([['c', true], ['o', false], ['mp', true], ['oser.jsx', false]])
  expect(marks('app.jsx', 'zz')).toEqual([['app.jsx', false]])
  expect(marks('app.jsx', '')).toEqual([['app.jsx', false]])
})

test('a folder\'s entries are narrowed by the letters typed, as paths from the session\'s folder', () => {
  const entries = [{ name: 'chat', kind: 'dir' }, { name: 'app.jsx', kind: 'file' }, { name: 'link', kind: 'link' }]
  expect(levelRows('src/ui', entries, '')).toEqual([
    { name: 'chat', about: '', path: 'src/ui/chat', kind: 'dir' },
    { name: 'app.jsx', about: '', path: 'src/ui/app.jsx', kind: 'file' },
  ])
  expect(levelRows('src', entries, 'ajx').map((row) => row.name)).toEqual(['app.jsx'])
  expect(rowOf('src/ui/app.jsx', 'file')).toEqual({ name: 'app.jsx', about: 'src/ui', path: 'src/ui/app.jsx', kind: 'file' })
})

test('the commits are a level of their own: opened by any key, its crumb named for it', () => {
  const commits = { kind: 'commits' }
  expect(['Enter', 'ArrowRight', 'click', 'Tab'].map((key) => rowAction(commits, key)))
    .toEqual(['open', 'open', 'open', 'open'])
  const source = { kind: 'source' }
  expect(['Enter', 'Tab', 'click'].map((key) => rowAction(source, key))).toEqual(['attach', 'attach', 'attach'])
  expect(rowAction(source, 'ArrowRight')).toBeNull()
  const levels = moveLevels([], { type: 'open', path: COMMITS })
  expect(crumbsOf(levels)).toEqual([{ label: '@', at: -1 }, { label: 'Commits', at: 0 }])
})
