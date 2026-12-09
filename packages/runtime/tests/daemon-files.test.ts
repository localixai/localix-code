/**
 * The files a host reads and writes through localixd: a path is placed in the deepest of the
 * host's folders, one outside them all (or stepping up out of one) is refused before anything is
 * asked; a write replaces a file only while it still reads what the core expects, by the hash its
 * read gave; a file's bytes come back as they are.
 */
import { describe, expect, test } from 'bun:test'

import { daemonFiles, OutsideFolders, placeIn, standIn } from '../src/daemon-files.ts'

type Call = { readonly method: string; readonly params: unknown }

function daemon(answer: (method: string, params: unknown) => unknown) {
  const calls: Call[] = []
  const request = standIn(async (method, params) => {
    calls.push({ method, params })
    return answer(method, params)
  })
  return { calls, request }
}

const READ = { size: 3, modified: 1, hash: 'h1', text: 'one', binary: false, tooLarge: false }

describe('a path among the host’s folders', () => {
  test('is placed in the deepest folder that holds it', () => {
    const roots = ['/w/shop', '/w/shop/web', '/w/other/']
    expect(placeIn(roots, '/w/shop/web/a.ts')).toEqual({ root: '/w/shop/web', path: 'a.ts' })
    expect(placeIn(roots, '/w/shop/api/b.ts')).toEqual({ root: '/w/shop', path: 'api/b.ts' })
    expect(placeIn(roots, '/w/other')).toEqual({ root: '/w/other', path: '' })
  })

  test('outside every folder, beside one or stepping up, is no place', () => {
    const roots = ['/w/shop']
    expect(placeIn(roots, '/w/shopping/a.ts')).toBeNull()
    expect(placeIn(roots, '/etc/passwd')).toBeNull()
    expect(placeIn(roots, '/w/shop/../../etc/passwd')).toBeNull()
    expect(placeIn(roots, 'a.ts')).toBeNull()
  })
})

describe('the core’s files through localixd', () => {
  test('a read asks the daemon, never outside the folders', async () => {
    const { calls, request } = daemon(() => READ)
    const files = daemonFiles(request, () => ['/w/shop'])
    expect(await files.read('/w/shop/a.ts')).toBe('one')
    expect(calls).toEqual([
      { method: '_ai.localix/files/read', params: { root: '/w/shop', path: 'a.ts' } },
    ])
    expect(files.read('/home/ana/.ssh/id_ed25519')).rejects.toBeInstanceOf(OutsideFolders)
    expect(calls).toHaveLength(1)
  })

  test('a binary file has no text', async () => {
    const { request } = daemon(() => ({ ...READ, text: undefined, binary: true }))
    expect(await daemonFiles(request, () => ['/w']).read('/w/a.png')).toBeNull()
  })

  test('a write goes with the hash read, and not when the file moved on', async () => {
    const { calls, request } = daemon((method) => (method.endsWith('read') ? READ : {}))
    const files = daemonFiles(request, () => ['/w'])
    expect(await files.write('/w/a.ts', 'one', 'two')).toBe(true)
    expect(calls.at(-1)).toEqual({
      method: '_ai.localix/files/write',
      params: { root: '/w', path: 'a.ts', text: 'two', base: 'h1' },
    })
    expect(await files.write('/w/a.ts', 'changed since', 'two')).toBe(false)
    expect(calls.filter((call) => call.method.endsWith('write'))).toHaveLength(1)
  })

  test('a write the daemon finds stale is not done, and says so as false', async () => {
    const { request } = daemon((method) => {
      if (method.endsWith('read')) return READ
      throw Object.assign(new Error('conflict'), { code: -32010 })
    })
    expect(await daemonFiles(request, () => ['/w']).write('/w/a.ts', 'one', 'two')).toBe(false)
  })

  test('a file’s bytes come back as they are', async () => {
    const { calls, request } = daemon(() => ({ ...READ, text: undefined, data: 'AQAC' }))
    const read = await daemonFiles(request, () => ['/w']).bytes('/w/a.bin')
    expect(calls[0]?.params).toEqual({ root: '/w', path: 'a.bin', bytes: true })
    expect([...(read.bytes ?? [])]).toEqual([1, 0, 2])
  })
})
