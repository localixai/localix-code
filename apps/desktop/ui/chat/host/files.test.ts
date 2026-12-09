//! The chat's file ports over localixd's files methods: paths inside the project only, and a write
//! that replaces a file only while it still reads what the core expects.
import { describe, expect, test } from 'bun:test'

import { standIn } from '@localix-code/runtime'

import { inProject, projectFiles } from './files'

/** A localixd with one folder of files, keyed by their path relative to `/p`. */
function daemon(files: Record<string, string>) {
  const asked: { method: string; params: Record<string, unknown> }[] = []
  const hash = (text: string) => `h:${text}`
  const answer = async (method: string, raw: unknown): Promise<unknown> => {
    const params = raw as Record<string, unknown>
    asked.push({ method, params })
    const path = String(params.path)
    const now = files[path]
    if (method === '_ai.localix/files/read') {
      if (now === undefined) throw Object.assign(new Error('missing'), { code: -32002 })
      return {
        text: now,
        hash: hash(now),
        size: now.length,
        modified: 0,
        binary: false,
        tooLarge: false,
      }
    }
    if (now === undefined || params.base !== hash(now))
      throw Object.assign(new Error('conflict'), { code: -32010 })
    files[path] = String(params.text)
    return { hash: hash(files[path]), size: 0 }
  }
  return { request: standIn(answer), answer, asked, files }
}

describe('a path as localixd takes it', () => {
  test('inside the project it is relative, outside it is nothing', () => {
    expect(inProject('/p', '/p/src/a.ts')).toBe('src/a.ts')
    expect(inProject('/p/', '/p/a.ts')).toBe('a.ts')
    expect(inProject('/p', '/pq/a.ts')).toBeNull()
    expect(inProject('/p', 'src/a.ts')).toBe('src/a.ts')
  })
})

describe('the chat reads and writes through localixd', () => {
  test('a file is read in the project, and one outside it is not asked for', async () => {
    const d = daemon({ 'a.ts': 'one' })
    const files = projectFiles(d.request, () => '/p')
    expect(await files.read('/p/a.ts')).toBe('one')
    expect(await files.read('/elsewhere/a.ts')).toBeNull()
    expect(d.asked.map((ask) => ask.params)).toEqual([{ root: '/p', path: 'a.ts' }])
  })

  test('an undo writes the file back on the hash it was read with', async () => {
    const d = daemon({ 'a.ts': 'after' })
    const files = projectFiles(d.request, () => '/p')
    expect(await files.write('/p/a.ts', 'after', 'before')).toBe(true)
    expect(d.files['a.ts']).toBe('before')
    expect(d.asked.at(-1)?.params).toEqual({
      root: '/p',
      path: 'a.ts',
      text: 'before',
      base: 'h:after',
    })
  })

  test('a file changed since is left as it is', async () => {
    const d = daemon({ 'a.ts': 'edited by hand' })
    const files = projectFiles(d.request, () => '/p')
    expect(await files.write('/p/a.ts', 'after', 'before')).toBe(false)
    expect(d.files['a.ts']).toBe('edited by hand')
    expect(d.asked.map((ask) => ask.method)).toEqual(['_ai.localix/files/read'])
  })

  test('a file changed between the read and the write is left as it is', async () => {
    const d = daemon({ 'a.ts': 'after' })
    const racing = standIn(async (method, params) => {
      if (method === '_ai.localix/files/write') d.files['a.ts'] = 'raced'
      return d.answer(method, params)
    })
    expect(await projectFiles(racing, () => '/p').write('/p/a.ts', 'after', 'before')).toBe(false)
    expect(d.files['a.ts']).toBe('raced')
  })

  test('without a project nothing is read or written', async () => {
    const d = daemon({ 'a.ts': 'x' })
    const files = projectFiles(d.request, () => '')
    expect(await files.read('/p/a.ts')).toBeNull()
    expect(await files.write('/p/a.ts', 'x', 'y')).toBe(false)
    expect(d.asked).toEqual([])
  })
})
