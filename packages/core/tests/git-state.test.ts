/**
 * A project's Git state built from localixd's answers, as the desktop builds it: each file in the
 * group its marks say, the branch or a detached head, and the last commit pushed only when the
 * branch is level with its upstream.
 */
import { describe, expect, test } from 'bun:test'

import { stateOf } from '../src/git/state.ts'

const file = (path: string, index: string, worktree: string, more = {}) => ({
  path,
  index,
  worktree,
  ...more,
})

const STATUS = {
  repository: true,
  branch: 'main',
  head: 'abc1234',
  upstream: 'origin/main',
  ahead: 1,
  behind: 0,
  truncated: false,
  remote: 'origin',
  files: [
    file('src/a.ts', 'modified', 'modified', {
      staged: { added: 2, removed: 1 },
      changed: { added: 1, removed: 0 },
    }),
    file('new.ts', 'untracked', 'untracked', { changed: { added: 5, removed: 0 } }),
    file('b.ts', 'renamed', 'unmodified', { from: 'old-b.ts' }),
    file('c.ts', 'conflicted', 'conflicted'),
    file('dist/x.js', 'ignored', 'ignored'),
  ],
}

describe('the Git state is built from localixd as the desktop builds it', () => {
  test('each file goes to the group its marks say, with its lines', () => {
    const state = stateOf(STATUS, { current: 'main', branches: [] }, [], 3)
    expect(state.seq).toBe(3)
    expect(state.repo).toBe('ok')
    expect(state.conflicts.map((entry) => [entry.path, entry.status])).toEqual([['c.ts', '!']])
    expect(state.staged.map((entry) => [entry.path, entry.status, entry.from])).toEqual([
      ['b.ts', 'R', 'old-b.ts'],
      ['src/a.ts', 'M', null],
    ])
    expect(state.changes.map((entry) => [entry.path, entry.status, entry.added])).toEqual([
      ['new.ts', 'U', 5],
      ['src/a.ts', 'M', 1],
    ])
    expect(state.staged.find((entry) => entry.path === 'src/a.ts')?.added).toBe(2)
  })

  test('the branch, its upstream and the last commit, pushed only when level', () => {
    const commits = [{ hash: 'abc1234', subject: 'Add a', author: 'me', date: '' }]
    const ahead = stateOf(STATUS, { current: 'main', branches: [] }, commits, 1)
    expect(ahead.branch).toBe('main')
    expect(ahead.detached).toBe(false)
    expect(ahead.remote).toBe(true)
    expect(ahead.lastCommit).toEqual({ summary: 'Add a', pushed: false })
    const level = stateOf({ ...STATUS, ahead: 0 }, null, commits, 1)
    expect(level.lastCommit?.pushed).toBe(true)
  })

  test('no branch is a detached head; branches name the current one', () => {
    const branches = {
      current: 'main',
      branches: [
        { name: 'main', head: 'a', ahead: 0, behind: 0, gone: false },
        { name: 'dev', head: 'b', ahead: 0, behind: 0, gone: false },
      ],
    }
    const state = stateOf({ ...STATUS, branch: undefined }, branches, [], 1)
    expect(state.detached).toBe(true)
    expect(state.branches).toEqual([
      { name: 'main', current: true },
      { name: 'dev', current: false },
    ])
  })
})
