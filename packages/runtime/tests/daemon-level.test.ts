/**
 * The `@` list from localixd: with nothing typed it is the chat's folder as it lies (folders first, each
 * leading in), a folder's level lists that folder with crumbs from the chat's folder down, typed
 * text filters a level or, at the top, is searched for by localixd.
 */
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
    const level = await mentionLevel(request, '/w/shop', '', null)
    expect(calls).toEqual([
      { method: '_ai.localix/files/list', params: { root: '/w/shop', path: '' } },
    ])
    expect(level.results.map((row) => [row.label, row.scope])).toEqual([
      ['src', 'dir:/w/shop/src'],
      ['README.md', null],
      ['run', null],
    ])
    expect(level.crumbs).toEqual([])
  })

  test("a folder's level: its entries and the crumbs from the chat's folder down", async () => {
    const { calls, request } = daemon({ '_ai.localix/files/list': LISTING })
    const level = await mentionLevel(request, '/w/shop', 're', 'dir:/w/shop/src')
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
    const level = await mentionLevel(request, '/w/shop', 'app', null)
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
    const level = await mentionLevel(request, '/w/shop', '', 'dir:/tmp/x')
    expect(calls[0]?.params).toEqual({ root: '/tmp/x', path: '' })
    expect(level.crumbs).toEqual([{ scope: 'dir:/tmp/x', label: 'x' }])
  })
})
