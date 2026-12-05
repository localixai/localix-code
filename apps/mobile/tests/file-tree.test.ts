/**
 * The drawer's file tree reads localixd's answers: a folder's entries and whether the list was cut
 * short, and the changed files git reports, none when the folder is no repository.
 */
import { describe, expect, test } from 'bun:test'

import { changedFiles, folderOf } from '../src/file-tree.tsx'

describe('file tree', () => {
  test('a listing is a folder state; anything else an empty one', () => {
    const entries = [{ name: 'a.ts', kind: 'file' as const, modified: 1 }]
    expect(folderOf({ entries, truncated: true })).toEqual({
      entries,
      truncated: true,
      failed: false,
    })
    expect(folderOf(null)).toEqual({ entries: [], truncated: false, failed: false })
  })

  test("git's changed files, or none", () => {
    const files = [{ path: 'a.ts', index: 'unmodified' as const, worktree: 'modified' as const }]
    expect(changedFiles({ repository: true, files })).toEqual(files)
    expect(changedFiles({ repository: false })).toEqual([])
  })
})
