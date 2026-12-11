//! How the search's list is laid out in sections, before and after something is typed.
import { describe, expect, test } from 'bun:test'
import { entries, search } from './entries'
import { sections } from './sections'

const told = {
  project: '/p',
  shown: 't1',
  keys: {},
  places: [{ key: '/p', name: 'p', folder: '/p' }],
  tabs: [1, 2, 3, 4, 5, 6].map((n) => ({
    key: `t${n}`,
    kind: 'term',
    title: `zsh ${n}`,
    work: `Work Session ${n}`,
    group: '/p',
  })),
  commands: [
    { id: 'new-terminal', title: 'New Terminal', group: 'Tabs', does: 'key new terminal' },
    { id: 'settings', title: 'Settings…', group: 'App', does: 'key settings' },
    { id: 'reload', title: 'Reload Page', group: 'Page', does: 'reload' },
  ],
}
const all = entries(told)
const titles = (laid: ReturnType<typeof sections>) =>
  laid.map((section) => [section.title, section.entries.length])

describe('sections', () => {
  test('before anything is typed: a few sessions and the commands people start with', () => {
    expect(titles(sections(all, [], '', 'All'))).toEqual([
      ['Sessions', 5],
      ['Start', 2],
    ])
  })

  test('a scope lists its own type alone', () => {
    expect(titles(sections(all, [], '', 'Commands'))).toEqual([['Commands', 3]])
  })

  test('typed: the best match on its own, then the rest by type, never an empty section', () => {
    const found = search(all, 'es')
    expect(titles(sections(all, found, 'es', 'All'))).toEqual([
      ['Top Hit', 1],
      ['Sessions', 4],
      ['Commands', 1],
    ])
  })

  test('typed in a scope: only that type', () => {
    const found = search(all, 'session')
    expect(titles(sections(all, found, 'session', 'Sessions'))).toEqual([['Sessions', 6]])
  })

  test('nothing found is no section at all', () => {
    expect(sections(all, [], 'zzq', 'All')).toEqual([])
  })
})
