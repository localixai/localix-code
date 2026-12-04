/**
 * The chips' Git as the editor's Git extension says it: the branch, else a detached commit;
 * commits to push and pull; no lines counted, since the editor's Git counts none.
 */
import { expect, test } from 'bun:test'

import { readGit } from '../src/workspace-info.ts'

test('a branch with commits to push and pull', () => {
  expect(readGit({ name: 'main', commit: '0123abcdef', ahead: 2, behind: 1 })).toEqual({
    branch: 'main',
    head: '0123abc',
    ahead: 2,
    behind: 1,
    added: null,
    removed: null,
  })
})

test('a detached HEAD says its commit, and no upstream is nothing to push or pull', () => {
  expect(readGit({ commit: '0123abcdef' })).toMatchObject({
    branch: null,
    head: '0123abc',
    ahead: 0,
    behind: 0,
  })
})

test('no repository is no Git', () => {
  expect(readGit(null)).toBeNull()
  expect(readGit(undefined)).toBeNull()
})
