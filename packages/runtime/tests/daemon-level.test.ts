/**
 * The `@` list from localixd: with nothing typed it is the chat's folder as it lies (folders first, each
 * leading in), a folder's level lists that folder with crumbs from the chat's folder down, typed
 * text filters a level or, at the top, is searched for by localixd.
 */
import { RpcError } from '@localix-ai/localixd-sdk'
import { describe, expect, test } from 'bun:test'

import { standIn } from '../src/daemon-files.ts'
import { mentionLevel } from '../src/mentions/daemon-level.ts'

type Call = { readonly method: string; readonly params: unknown }

const daemon = (answers: Readonly<Record<string, unknown>>) => {
  const calls: Call[] = []
  const request = standIn((method, params) => {
    calls.push({ method, params })
    return Promise.resolve(answers[method] ?? {})
  })
  return { calls, request }
}

const LISTING = {
  entries: [
    { name: 'README.md', kind: 'file' },
    { name: 'src', kind: 'dir' },
    { name: 'node_modules', kind: 'dir' },
    { name: 'run', kind: 'link' },
    { name: 'sock', kind: 'other' },
  ],
  truncated: false,
}

describe('the @ list on a phone', () => {
  test('nothing typed: the folder itself, folders first, each leading in', async () => {
    const { calls, request } = daemon({ '_ai.localix/files/list': LISTING })
    const level = await mentionLevel({ request }, '/w/shop', '', null)
    expect(calls).toContainEqual({
      method: '_ai.localix/files/list',
      params: { root: '/w/shop', path: '' },
    })
    expect(level.results.map((row) => [row.label, row.scope])).toEqual([
      ['src', 'dir:/w/shop/src'],
      ['README.md', null],
      ['run', null],
    ])
    expect(level.crumbs).toEqual([])
  })

  test('a link to a folder is a folder: it leads in, wherever it leads', async () => {
    const calls: unknown[] = []
    const request = standIn((method, params) => {
      if (method !== '_ai.localix/files/list') return Promise.resolve({})
      calls.push(params)
      const { path } = params as { readonly path: string }
      // Like localixd: a link that leaves the folder is refused as a path under it.
      if (path === 'docs')
        return Promise.reject(new RpcError(-32602, 'outside', { kind: 'outside' }))
      const entries = [
        { name: 'docs', kind: 'link', target: 'dir' },
        { name: 'run', kind: 'link', target: 'file' },
      ]
      return Promise.resolve({ entries, truncated: false })
    })
    const top = await mentionLevel({ request }, '/w/shop', '', null)
    expect(top.results.map((row) => [row.label, row.ref?.kind, row.scope])).toEqual([
      ['docs', 'folder', 'dir:/w/shop/docs'],
      ['run', 'file', null],
    ])
    const inside = await mentionLevel({ request }, '/w/shop', '', 'dir:/w/shop/docs')
    expect(inside.results.map((row) => row.label)).toEqual(['docs', 'run'])
    expect(calls.at(-1)).toEqual({ root: '/w/shop/docs', path: '' })
  })

  test("a folder's level: its entries and the crumbs from the chat's folder down", async () => {
    const { calls, request } = daemon({ '_ai.localix/files/list': LISTING })
    const level = await mentionLevel({ request }, '/w/shop', 're', 'dir:/w/shop/src')
    expect(calls[0]?.params).toEqual({ root: '/w/shop', path: 'src' })
    expect(level.results.map((row) => row.label)).toEqual(['README.md'])
    expect(level.crumbs).toEqual([
      { scope: 'dir:/w/shop', label: 'shop' },
      { scope: 'dir:/w/shop/src', label: 'src' },
    ])
  })

  test('typed text at the top is searched for; a found folder leads in', async () => {
    const { calls, request } = daemon({
      '_ai.localix/files/search': {
        matches: [
          { path: 'apps', kind: 'dir' },
          { path: 'src/app.ts', kind: 'file' },
        ],
      },
    })
    const level = await mentionLevel({ request }, '/w/shop', 'app', null)
    expect(calls[0]).toEqual({
      method: '_ai.localix/files/search',
      params: { root: '/w/shop', query: 'app', limit: 30 },
    })
    const app = level.results.find((row) => row.label === 'app.ts')
    expect(app?.ref).toEqual({ kind: 'file', path: '/w/shop/src/app.ts', lines: null })
    expect(level.results.find((row) => row.label === 'apps')?.scope).toBe('dir:/w/shop/apps')
  })

  test("a folder outside the chat's folder is listed by its own root", async () => {
    const { calls, request } = daemon({ '_ai.localix/files/list': LISTING })
    const level = await mentionLevel({ request }, '/w/shop', '', 'dir:/tmp/x')
    expect(calls[0]?.params).toEqual({ root: '/tmp/x', path: '' })
    expect(level.crumbs).toEqual([{ scope: 'dir:/tmp/x', label: 'x' }])
  })
})

const TASKS = {
  work: [
    {
      workId: 'w-2',
      projectId: 'p',
      root: '/w/shop',
      title: 'Ship the cart',
      revision: 1,
      createdAt: 't',
      updatedAt: 't',
      sessionId: 's-1',
    },
    {
      workId: 'w-1',
      projectId: 'p',
      root: '/w/shop',
      title: 'Fix the login',
      revision: 3,
      createdAt: 't',
      updatedAt: 't',
      column: 'doing',
      order: 1,
    },
  ],
  cursor: 'c',
}

describe('the @ list’s Board: localixd’s tasks of the folder', () => {
  test('the top leads into the board when the folder has a task, first', async () => {
    const { request } = daemon({
      '_ai.localix/files/list': LISTING,
      '_ai.localix/work/list': TASKS,
    })
    const level = await mentionLevel({ request }, '/w/shop', '', null)
    expect(level.results[0]).toMatchObject({ label: 'Board', detail: '2 cards', scope: 'board' })
  })

  test('no task, or a daemon that cannot list them: no Board row', async () => {
    const empty = daemon({
      '_ai.localix/files/list': LISTING,
      '_ai.localix/work/list': { work: [], cursor: 'c' },
    })
    const failing = standIn((method) =>
      method === '_ai.localix/work/list'
        ? Promise.reject(new Error('unknown method'))
        : Promise.resolve(LISTING),
    )
    for (const request of [empty.request, failing]) {
      const level = await mentionLevel({ request }, '/w/shop', '', null)
      expect(level.results.some((row) => row.label === 'Board')).toBe(false)
    }
  })

  test('the board’s level lists each task as a card’s chip, filtered by what is typed', async () => {
    const { calls, request } = daemon({ '_ai.localix/work/list': TASKS })
    const level = await mentionLevel({ request }, '/w/shop', 'login', 'board')
    expect(calls).toEqual([{ method: '_ai.localix/work/list', params: { root: '/w/shop' } }])
    expect(level.results.map((row) => row.ref)).toEqual([
      { kind: 'card', card: 'w-1', label: 'Fix the login' },
    ])
    expect(level.results[0]?.detail).toBe('Doing · agent')
    expect(level.crumbs).toEqual([{ scope: 'board', label: 'Board' }])
  })
})
