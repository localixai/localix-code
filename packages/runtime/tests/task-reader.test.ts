/**
 * The task open's reader (TERM-118 E6.3): a linked file read, why one could not be as a kind, a
 * read of an epoch that passed cancelled and said stale, and a branch's changes given only while
 * that branch is out in the work tree.
 */
import type { TaskView } from '@localix-code/contracts'
import { RpcError } from '@localix-ai/localixd-sdk'
import { describe, expect, test } from 'bun:test'

import { standIn } from '../src/daemon-files.ts'
import { taskReader } from '../src/task-reader.ts'

const TASK: TaskView = {
  id: 'a',
  projectId: 'p',
  root: '/code/shop',
  title: 'Fix',
  revision: 1,
  createdAt: 0,
  updatedAt: 0,
  archivedAt: null,
  chat: null,
  links: [],
  column: 'backlog',
  order: 1,
  note: null,
  worker: null,
  blocked: null,
  result: null,
  steps: [],
}
const FILE = { kind: 'file', path: 'src/a.rs' } as const
const BRANCH = { kind: 'gitBranch', repo: null, branch: 'fix/login' } as const
const DIFF = 'diff --git a/a.rs b/a.rs\n--- a/a.rs\n+++ b/a.rs\n@@ -1 +1 @@\n-old\n+new\n'

const failing = (code: number) =>
  taskReader(standIn(() => Promise.reject(new RpcError(code, 'no', null))))
const nothing = (_value: unknown): void => undefined

describe('a linked file', () => {
  test('is read at the task’s root', async () => {
    const asked: unknown[] = []
    const reader = taskReader(
      standIn((method, params) => {
        asked.push({ method, params })
        return Promise.resolve({ text: 'fn main() {}' })
      }),
    )
    expect(await reader.file(TASK, FILE, 1)).toEqual({
      at: 'read',
      value: { text: 'fn main() {}' },
    })
    expect(asked).toEqual([
      { method: '_ai.localix/files/read', params: { root: '/code/shop', path: 'src/a.rs' } },
    ])
  })

  test('not read says why as a kind', async () => {
    expect(await failing(-32002).file(TASK, FILE, 1)).toEqual({ at: 'failed', problem: 'missing' })
    expect(await failing(-32003).file(TASK, FILE, 1)).toEqual({
      at: 'failed',
      problem: 'forbidden',
    })
    expect(await failing(-32603).file(TASK, FILE, 1)).toEqual({
      at: 'failed',
      problem: 'unavailable',
    })
  })

  test('read for an epoch that passed is cancelled and said stale', async () => {
    const signals: AbortSignal[] = []
    let release: (value: unknown) => void = nothing
    const request = ((_method: string, _params: unknown, options?: { signal: AbortSignal }) => {
      if (options) signals.push(options.signal)
      return signals.length === 1
        ? new Promise<unknown>((resolve) => {
            release = resolve
          })
        : Promise.resolve({ text: 'b' })
    }) as unknown as Parameters<typeof taskReader>[0]
    const reader = taskReader(request)
    const first = reader.file(TASK, FILE, 1)
    const second = await reader.file(TASK, { kind: 'file', path: 'b.rs' }, 2)
    release({ text: 'a' })
    expect(await first).toEqual({ at: 'stale' })
    expect(signals[0]?.aborted).toBe(true)
    expect(second).toEqual({ at: 'read', value: { text: 'b' } })
  })
})

describe('a linked branch', () => {
  test('gives the work tree’s changes while it is out', async () => {
    const reader = taskReader(
      standIn((method) =>
        Promise.resolve(
          method === '_ai.localix/git/status'
            ? {
                repository: true,
                branch: 'fix/login',
                files: [{ path: 'a.rs', index: 'unmodified', worktree: 'modified' }],
              }
            : { diff: DIFF },
        ),
      ),
    )
    const read = await reader.branch(TASK, BRANCH, 1)
    expect(read).toMatchObject({ at: 'read', value: { branch: 'fix/login', more: 0 } })
    expect(read.at === 'read' ? read.value.files.map((file) => file.path) : []).toEqual(['a.rs'])
  })

  test('says another branch is out rather than give its changes, and never switches', async () => {
    const asked: string[] = []
    const reader = taskReader(
      standIn((method) => {
        asked.push(method)
        return Promise.resolve({ repository: true, branch: 'main', files: [] })
      }),
    )
    expect(await reader.branch(TASK, BRANCH, 1)).toEqual({
      at: 'failed',
      problem: 'branch_mismatch',
      current: 'main',
    })
    expect(asked).toEqual(['_ai.localix/git/status'])
  })

  test('outside a repository is missing', async () => {
    const reader = taskReader(standIn(() => Promise.resolve({ repository: false, files: [] })))
    expect(await reader.branch(TASK, BRANCH, 1)).toEqual({ at: 'failed', problem: 'missing' })
  })
})
