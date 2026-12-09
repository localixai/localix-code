/**
 * The workspace's Git read through localixd, against a stand-in daemon: the repositories under
 * the folders with their counts, base branch and GitHub remote; the chips' counts; a patch with
 * its untracked files named; a commit's text and a branch's as chips carry them; the last
 * commits. Nothing here asks the editor's git.
 */
import { describe, expect, test } from 'bun:test'

import { standIn } from '@localix-code/runtime'

import { MAX_HISTORY_BYTES } from '../src/context/cap-text.ts'
import { ProjectGit } from '../src/project/project-git.ts'

type Answer = (params: Record<string, unknown>) => unknown

function git(answers: Record<string, Answer>, folders = ['/w/shop']) {
  const asked: { method: string; params: unknown }[] = []
  const request = standIn(async (method, params) => {
    asked.push({ method, params })
    const answer = answers[method.replace('_ai.localix/', '')]
    if (answer === undefined) throw new Error(`not expected: ${method}`)
    return answer(params as Record<string, unknown>)
  })
  return { project: new ProjectGit(request, () => folders), asked }
}

const file = (path: string, index: string, worktree: string) => ({ path, index, worktree })

const status = (extra: Record<string, unknown> = {}) => ({
  repository: true,
  branch: 'feature/cart',
  head: '0123456789abcdef',
  ahead: 2,
  behind: 1,
  files: [
    file('a.ts', 'modified', 'unmodified'),
    file('b.ts', 'unmodified', 'modified'),
    file('c.ts', 'untracked', 'untracked'),
  ],
  truncated: false,
  ...extra,
})

describe('the repositories', () => {
  test('each under the folders, with its counts, base and GitHub remote', async () => {
    const { project } = git({
      'git/repositories': () => ({ repositories: ['', 'tools/cli'], truncated: false }),
      'git/status': ({ root }) =>
        root === '/w/shop'
          ? status({
              defaultBranch: 'origin/main',
              remoteUrl: 'https://github.com/localixai/shop.git',
            })
          : status({ branch: 'main', files: [], defaultBranch: 'origin/main' }),
    })
    expect(await project.repositories()).toEqual([
      {
        folder: '/w/shop',
        name: 'shop',
        working: 2,
        staged: 1,
        base: 'origin/main',
        github: 'localixai/shop',
      },
      { folder: '/w/shop/tools/cli', name: 'cli', working: 0, staged: 0, base: null, github: null },
    ])
  })

  test('with no remote, a local main other than the head is the base', async () => {
    const { project } = git({
      'git/repositories': () => ({ repositories: [''], truncated: false }),
      'git/status': () => status(),
      'git/branches': () => ({
        repository: true,
        branches: [{ name: 'main' }, { name: 'feature/cart' }],
        truncated: false,
      }),
    })
    expect((await project.repositories())[0]?.base).toBe('main')
  })

  test('the chips: distinct changed files across them, the first one’s branch', async () => {
    const { project } = git({
      'git/repositories': () => ({ repositories: ['', 'web'], truncated: false }),
      'git/status': () => status(),
    })
    expect(await project.counts()).toEqual({
      changes: 6,
      git: {
        branch: 'feature/cart',
        head: '0123456',
        ahead: 2,
        behind: 1,
        added: null,
        removed: null,
      },
    })
  })

  test('no repository is no Git, and nothing changed', async () => {
    const { project } = git({
      'git/repositories': () => ({ repositories: [], truncated: false }),
    })
    expect(await project.counts()).toEqual({ changes: 0, git: null })
  })
})

describe('what a chip carries', () => {
  test('the changes: the patch, then each untracked file by name', async () => {
    const { project, asked } = git({
      'git/patch': () => ({
        patch: '--- a/a.ts\n+++ b/a.ts\n',
        untracked: ['n.ts'],
        truncated: false,
      }),
    })
    expect(await project.diff('/w/shop', false)).toBe('--- a/a.ts\n+++ b/a.ts\nUntracked: n.ts')
    expect(asked[0]).toEqual({
      method: '_ai.localix/git/patch',
      params: { root: '/w/shop', staged: false },
    })
  })

  test('a branch is its commits since the base; a long one is cut', async () => {
    const { project, asked } = git({
      'git/patch': () => ({ patch: '+x\n'.repeat(40_000), untracked: [], truncated: false }),
    })
    const text = (await project.branchText('/w/shop', 'origin/main')) ?? ''
    expect(asked[0]?.params).toEqual({ root: '/w/shop', base: 'origin/main' })
    expect(Buffer.byteLength(text)).toBeLessThan(MAX_HISTORY_BYTES + 100)
    expect(text.endsWith('(the branch is longer; cut at 64 KiB)')).toBe(true)
  })

  test('a commit as git shows it', async () => {
    const { project } = git({
      'git/show': ({ commit }) => ({
        text: `commit ${String(commit)}\n\n    Fix cart\n`,
        truncated: false,
      }),
    })
    expect(await project.commitText('/w/shop', 'abc1')).toBe('commit abc1\n\n    Fix cart')
  })

  test('the last commits, and the files the work tree changed', async () => {
    const { project } = git({
      'git/log': () => ({
        commits: [
          { hash: 'abc', subject: 'Fix cart', author: 'Ann', date: '2026-11-29T10:00:00Z' },
        ],
        more: false,
      }),
      'git/status': () => status(),
    })
    expect(await project.commits('/w/shop', 5)).toEqual([
      {
        hash: 'abc',
        message: 'Fix cart',
        authorName: 'Ann',
        authorDate: new Date('2026-11-29T10:00:00Z'),
      },
    ])
    expect(await project.changedFiles('/w/shop')).toEqual(['/w/shop/b.ts', '/w/shop/c.ts'])
  })
})
