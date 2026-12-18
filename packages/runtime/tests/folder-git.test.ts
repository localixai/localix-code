/**
 * The open folder's Git for the core's workspace (`loopback/folder-git.ts`): a folder chosen is
 * told at once with no Git, then with its branch, counts and changes once `git/status` answers;
 * a connection reads it again; a folder that is no repository says no Git.
 */
import { describe, expect, test } from 'bun:test'
import type { WorkspaceView } from '@localix-code/contracts'

import { HostNotes } from '../src/host-notes.ts'
import { folderSetter } from '../src/loopback/folder-git.ts'

const STATUS = {
  repository: true,
  branch: 'fix/login',
  head: 'abcdef1234',
  ahead: 1,
  behind: 0,
  truncated: false,
  files: [
    { path: 'a.ts', index: 'unmodified', worktree: 'modified', changed: { added: 3, removed: 1 } },
    { path: 'b.ts', index: 'added', worktree: 'unmodified', staged: { added: 5, removed: 0 } },
  ],
}

function setup(answer: () => Promise<unknown>) {
  const told: WorkspaceView[] = []
  const notes = new HostNotes()
  let folder: string | null = null
  const chosen = {
    get: () => folder,
    set: (next: string | null) => (next === folder ? false : ((folder = next), true)),
  }
  const folderControl = folderSetter({
    request: (() => answer()) as never,
    notes,
    chosen,
    feed: (event) => told.push(event.workspace),
    follow: () => Promise.resolve(),
  })
  return { told, notes, set: folderControl.set, dispose: folderControl.dispose }
}

const settle = () => new Promise((done) => setTimeout(done, 0))

describe('the open folder’s Git', () => {
  test('a folder chosen is told at once with no Git, then with its branch and changes', async () => {
    const { told, set } = setup(() => Promise.resolve(STATUS))
    set('/work/alpha')
    expect(told[0]?.git).toBeNull()
    await settle()
    expect(told.at(-1)).toMatchObject({
      folders: [{ name: 'alpha', path: '/work/alpha' }],
      changes: 2,
      git: { branch: 'fix/login', head: 'abcdef1', ahead: 1, behind: 0, added: 8, removed: 1 },
    })
  })

  test('a connection reads it again; no repository says no Git', async () => {
    let reads = 0
    const { told, notes, set } = setup(() => {
      reads += 1
      return reads === 1 ? Promise.resolve(STATUS) : Promise.reject(new Error('not a repository'))
    })
    set('/work/alpha')
    await settle()
    notes.connected()
    await settle()
    expect(reads).toBe(2)
    expect(told.at(-1)?.git).toBeNull()
    expect(told.at(-1)?.changes).toBe(0)
  })

  test('a folder localixd says is no repository has no branch chip and no changes', async () => {
    const plain = { repository: false, ahead: 0, behind: 0, truncated: false, files: [] }
    const { told, set } = setup(() => Promise.resolve(plain))
    set('/work/beta')
    await settle()
    expect(told.at(-1)?.git).toBeNull()
    expect(told.at(-1)?.changes).toBe(0)
  })

  test('working-tree file changes refresh Git status and dispose stops listening', async () => {
    let reads = 0
    const { notes, set, dispose } = setup(() => {
      reads += 1
      return Promise.resolve(STATUS)
    })
    set('/work/alpha')
    await settle()
    expect(reads).toBe(1)
    const handlers = notes.handlers(() => true)
    void handlers['_ai.localix/files/changed']?.(
      { root: '/work/alpha', dirs: ['src'], git: false },
      {} as never,
    )
    await settle()
    expect(reads).toBe(2)
    dispose()
    void handlers['_ai.localix/files/changed']?.(
      { root: '/work/alpha', dirs: ['src'], git: true },
      {} as never,
    )
    await settle()
    expect(reads).toBe(2)
  })
})
