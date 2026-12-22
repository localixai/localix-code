/**
 * A project read through localixd, as the pages show it: a folder's entries and whether the list
 * was cut short, the Git state with its changed files (none outside a repository), a file's text
 * or why there is none, a path inside the project, and a file's diff from Git's unified text.
 */
import { describe, expect, test } from 'bun:test'

import { folderOf, insideRoot, NO_GIT, shownOf, statusOf, workspaceOf } from '../src/workspace.ts'
import { standIn } from '../src/daemon-files.ts'

describe('a folder', () => {
  test('a listing is a folder state', () => {
    const entries = [{ name: 'a.ts', kind: 'file' as const, modified: 1 }]
    expect(folderOf({ entries, truncated: true })).toEqual({
      entries,
      truncated: true,
      failed: false,
    })
  })
})

describe('a link in a folder', () => {
  test('to a folder is listed as a folder, so the tree unfolds it; any other as it is', async () => {
    const at = { modified: 1 }
    const request = standIn(() =>
      Promise.resolve({
        entries: [
          { name: 'docs', kind: 'link', target: 'dir', ...at },
          { name: 'a.md', kind: 'link', target: 'file', ...at },
          { name: 'gone', kind: 'link', ...at },
        ],
        truncated: false,
      }),
    )
    const { entries } = await workspaceOf(request, '/p').list('')
    expect(entries?.map(({ name, kind }) => [name, kind])).toEqual([
      ['docs', 'dir'],
      ['a.md', 'link'],
      ['gone', 'link'],
    ])
  })
})

describe('git', () => {
  test("git's branch and changed files, or none outside a repository", () => {
    const files = [{ path: 'a.ts', index: 'unmodified', worktree: 'modified' }]
    const status = { ahead: 0, behind: 0, truncated: false }
    expect(statusOf({ ...status, repository: true, branch: 'main', files })).toEqual({
      repository: true,
      branch: 'main',
      files,
    })
    expect(statusOf({ ...status, repository: false, files: [] })).toEqual(NO_GIT)
  })

  test("a file's diff is read from git's unified text, at the project's path", async () => {
    const text = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,2 +1,2 @@',
      ' one',
      '-two',
      '+three',
      '',
    ].join('\n')
    const asked: unknown[] = []
    const request = standIn((method, params) => {
      asked.push([method, params])
      return Promise.resolve(
        method === '_ai.localix/git/repositories'
          ? { repositories: [], truncated: false }
          : { diff: text, truncated: false },
      )
    })
    const diff = await workspaceOf(request, '/p').diff('src/a.ts')
    // The project's repositories are listed first; one with none listed is the project itself.
    expect(asked).toEqual([
      ['_ai.localix/git/repositories', { root: '/p' }],
      ['_ai.localix/git/diff', { root: '/p', path: 'src/a.ts', staged: false }],
    ])
    expect(diff?.path).toBe('src/a.ts')
    expect([diff?.added, diff?.removed]).toEqual([1, 1])
    expect(diff?.hunks[0]?.lines.map((line) => line.kind)).toEqual(['context', 'removed', 'added'])
  })

  test('a status that fails reads as no repository', async () => {
    const request = standIn(() => Promise.reject(new Error('gone')))
    expect(await workspaceOf(request, '/p').status()).toEqual(NO_GIT)
  })
})

describe('a file to show', () => {
  test('the text when there is one, otherwise why not', () => {
    const read = { size: 3, modified: 1, binary: false, tooLarge: false }
    expect(shownOf({ ...read, text: 'hi\n' })).toEqual({ text: 'hi\n' })
    expect(shownOf({ ...read, tooLarge: true })).toHaveProperty('note')
    expect(shownOf({ ...read, binary: true })).toHaveProperty('note')
    expect(shownOf(read)).toHaveProperty('note')
  })

  test('a path inside the folder, or null outside it', () => {
    expect(insideRoot('/root/app', '/root/app/src/a.ts')).toBe('src/a.ts')
    expect(insideRoot('/root/app/', '/root/app/a.ts')).toBe('a.ts')
    expect(insideRoot('/root/app', '/root/application/a.ts')).toBeNull()
  })
})
