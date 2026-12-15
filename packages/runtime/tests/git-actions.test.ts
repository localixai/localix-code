/**
 * A project's Git through localixd: read into the shared state (a folder outside a repository or a
 * machine without Git is a bare state, a status that fails is a state that says why), and each
 * operation asked of localixd by its own method, its refusal worded for the failure block.
 */
import { RpcError } from '@localix-ai/localixd-sdk'
import { describe, expect, test } from 'bun:test'

import { standIn } from '../src/daemon-files.ts'
import { gitOf } from '../src/git/actions.ts'

const ROOT = '/work/shop'
const REFUSED = -32011

function daemon(answers: Record<string, (params: Record<string, unknown>) => unknown>) {
  const asked: [string, unknown][] = []
  const request = standIn(async (method, params) => {
    asked.push([method, params])
    const answer = answers[method.replace('_ai.localix/git/', '')]
    if (answer === undefined) return {}
    return answer(params as Record<string, unknown>)
  })
  return { git: gitOf(request, ROOT), asked }
}

const refusal = (kind: string, message: string, output?: string) => () => {
  throw new RpcError(REFUSED, message, { kind, message, ...(output ? { output } : {}) })
}

describe('a project Git through localixd', () => {
  test('a read asks status, branches and the log, and builds the state', async () => {
    const { git, asked } = daemon({
      status: () => ({
        repository: true,
        branch: 'main',
        head: 'abc',
        ahead: 0,
        behind: 2,
        upstream: 'origin/main',
        truncated: false,
        files: [{ path: 'a.ts', index: 'unmodified', worktree: 'modified' }],
      }),
      branches: () => ({ repository: true, current: 'main', branches: [], truncated: false }),
      log: () => ({
        commits: [{ hash: 'abc', subject: 'First', author: 'me', date: '' }],
        more: false,
      }),
    })
    const state = await git.read(4)
    if (state === null) throw new Error('read nothing')
    expect(state.seq).toBe(4)
    expect(state.behind).toBe(2)
    expect(state.changes.map((entry) => entry.path)).toEqual(['a.ts'])
    expect(state.lastCommit?.summary).toBe('First')
    expect(asked.map(([method]) => method)).toContain('_ai.localix/git/status')
    expect(asked[0]?.[1]).toEqual({ root: ROOT, counts: true })
  })

  test('outside a repository or without Git the state is bare; a failed status says why', async () => {
    const none = daemon({ status: refusal('not-a-repository', 'not a repository') })
    expect((await none.git.read(1))?.repo).toBe('none')
    const noGit = daemon({ status: refusal('no-git', 'git missing') })
    expect((await noGit.git.read(1))?.repo).toBe('no-git')
    const failed = daemon({ status: refusal('failed', 'status failed', 'fatal: bad object HEAD') })
    const state = await failed.git.read(1)
    expect(state?.repo).toBe('ok')
    expect(state?.error?.title).toBe('Status failed')
  })

  test('a read while localixd is not reached is nothing yet, no failure of Git', async () => {
    const git = gitOf(() => Promise.reject(new Error('localixd is not connected')), ROOT)
    expect(await git.read(1)).toBeNull()
  })

  test('each operation is asked of localixd by its own method and parameters', async () => {
    const { git, asked } = daemon({})
    await git.run({ op: 'stage', paths: ['a.ts'] })
    await git.run({ op: 'unstage-all' })
    await git.run({ op: 'discard', paths: ['b.ts'] })
    await git.run({ op: 'commit', message: 'Add a', amend: false, tracked: true })
    await git.run({ op: 'checkout', branch: 'dev' })
    await git.run({ op: 'new-branch', branch: 'feature' })
    await git.run({ op: 'undo-commit' })
    await git.run({ op: 'push' })
    expect(asked).toEqual([
      ['_ai.localix/git/stage', { root: ROOT, paths: ['a.ts'] }],
      ['_ai.localix/git/unstage', { root: ROOT, all: true }],
      ['_ai.localix/git/discard', { root: ROOT, paths: ['b.ts'], trash: true }],
      ['_ai.localix/git/commit', { root: ROOT, amend: false, all: true, message: 'Add a' }],
      ['_ai.localix/git/checkout', { root: ROOT, branch: 'dev' }],
      ['_ai.localix/git/branch', { root: ROOT, branch: 'feature' }],
      ['_ai.localix/git/uncommit', { root: ROOT }],
      ['_ai.localix/git/push', { root: ROOT }],
    ])
  })

  test('a refused operation comes back worded; one that worked comes back as none', async () => {
    const { git } = daemon({ commit: refusal('no-identity', 'who are you') })
    const said = await git.run({ op: 'commit', message: 'x', amend: false, tracked: false })
    expect(said?.title).toBe('Commit failed')
    expect(said?.hint).toContain('user.email')
    expect(await git.run({ op: 'fetch' })).toBeNull()
  })

  test('a branch name a branch cannot have is refused before asking', async () => {
    const { git, asked } = daemon({})
    expect((await git.run({ op: 'new-branch', branch: 'two words' }))?.title).toBe(
      'New branch failed',
    )
    expect(asked).toEqual([])
  })
})

test('a folder localixd says is in no repository is bare, never a detached head', async () => {
  const { git } = daemon({
    status: () => ({ repository: false, ahead: 0, behind: 0, files: [], truncated: false }),
  })
  const state = await git.read(2)
  expect(state?.repo).toBe('none')
  expect(state?.detached).toBe(false)
})
