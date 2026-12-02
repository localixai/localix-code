/**
 * Links in the transcript: what each written form names (path and lines), the order the
 * candidates are tried in (absolute and `~/` as is, else the session's folder, then each
 * workspace folder), the first that exists winning, misses answered, and the bounded cache.
 */
import { describe, expect, test } from 'bun:test'

import { Lru } from '../src/links/lru.ts'
import { candidatesFor, parseLink } from '../src/links/parse-link.ts'
import type { Lookups, OnDisk } from '../src/links/resolve-link.ts'
import { resolveLink } from '../src/links/resolve-link.ts'

describe('parseLink', () => {
  test('a bare path has no lines', () => {
    expect(parseLink('src/a.ts')).toEqual({ path: 'src/a.ts', lines: null })
  })

  test('line, line and column, a span, and the hash forms', () => {
    expect(parseLink('./a.ts:12')).toEqual({ path: './a.ts', lines: { start: 12, end: 12 } })
    expect(parseLink('a.ts:12:4')).toEqual({ path: 'a.ts', lines: { start: 12, end: 12 } })
    expect(parseLink('a.ts:3-9')).toEqual({ path: 'a.ts', lines: { start: 3, end: 9 } })
    expect(parseLink('a.ts#L3-L9')).toEqual({ path: 'a.ts', lines: { start: 3, end: 9 } })
    expect(parseLink('a.ts#L7')).toEqual({ path: 'a.ts', lines: { start: 7, end: 7 } })
  })

  test('quotes and trailing punctuation are not part of the path', () => {
    expect(parseLink('`src/a.ts`.')).toEqual({ path: 'src/a.ts', lines: null })
  })

  test('URLs, text with spaces and nothing are no path', () => {
    expect(parseLink('https://x.dev/a.ts')).toBeNull()
    expect(parseLink('two words')).toBeNull()
    expect(parseLink('  ')).toBeNull()
  })

  test('a backwards span is one line', () => {
    expect(parseLink('a.ts:9-3')).toEqual({ path: 'a.ts', lines: { start: 9, end: 9 } })
  })
})

describe('candidatesFor', () => {
  const folders = ['/w/one', '/w/two']

  test('relative: the base first, then each folder, each once', () => {
    expect(candidatesFor('src/a.ts', '/w/one', folders, '/home/me')).toEqual([
      '/w/one/src/a.ts',
      '/w/two/src/a.ts',
    ])
    expect(candidatesFor('./a.ts', null, folders, '/home/me')).toEqual([
      '/w/one/a.ts',
      '/w/two/a.ts',
    ])
  })

  test('absolute and home paths are taken as they are', () => {
    expect(candidatesFor('/etc/hosts', '/w/one', folders, '/home/me')).toEqual(['/etc/hosts'])
    expect(candidatesFor('~/notes.md', '/w/one', folders, '/home/me')).toEqual([
      '/home/me/notes.md',
    ])
  })
})

/** A disk of `entries`, and the workspace's files by name (`null`: none or several). */
const disk = (entries: Record<string, OnDisk>, names: Record<string, string | null> = {}) => {
  const asked: string[] = []
  const lookup: Lookups = {
    onDisk: async (path) => {
      asked.push(path)
      return entries[path] ?? 'none'
    },
    byName: async (name) => {
      asked.push(`name:${name}`)
      return names[name] ?? null
    },
  }
  return { asked, lookup }
}

describe('resolveLink', () => {
  const roots = { base: '/w/one', folders: ['/w/one', '/w/two'], home: '/home/me' }

  test('the first candidate that exists wins, keeping the lines', async () => {
    const { asked, lookup } = disk({ '/w/two/lib/b.ts': 'file' })
    const hit = await resolveLink('lib/b.ts:4', roots, lookup)
    expect(hit).toEqual({
      text: 'lib/b.ts:4',
      path: '/w/two/lib/b.ts',
      lines: { start: 4, end: 4 },
      folder: false,
    })
    expect(asked).toEqual(['/w/one/lib/b.ts', '/w/two/lib/b.ts'])
  })

  test('a folder is flagged', async () => {
    const { lookup } = disk({ '/w/one/src': 'folder' })
    expect((await resolveLink('src', roots, lookup)).folder).toBe(true)
  })

  test('a bare name missed by the joins is the one workspace file of that name', async () => {
    const { asked, lookup } = disk({}, { 'undo.ts': '/w/two/src/deep/undo.ts' })
    expect(await resolveLink('undo.ts:51', roots, lookup)).toEqual({
      text: 'undo.ts:51',
      path: '/w/two/src/deep/undo.ts',
      lines: { start: 51, end: 51 },
      folder: false,
    })
    expect(asked).toEqual(['/w/one/undo.ts', '/w/two/undo.ts', 'name:undo.ts'])
  })

  test('a join that hits wins before any name search', async () => {
    const { asked, lookup } = disk({ '/w/one/undo.ts': 'file' }, { 'undo.ts': '/w/x/undo.ts' })
    expect((await resolveLink('undo.ts', roots, lookup)).path).toBe('/w/one/undo.ts')
    expect(asked).toEqual(['/w/one/undo.ts'])
  })

  test('a path with a folder is never searched by name; several files of a name are a miss', async () => {
    const { asked, lookup } = disk({}, { 'b.ts': '/w/two/lib/b.ts' })
    expect((await resolveLink('lib/b.ts', roots, lookup)).path).toBeNull()
    expect(asked).not.toContain('name:b.ts')
    const ambiguous = disk({}, { 'index.ts': null })
    expect((await resolveLink('index.ts', roots, ambiguous.lookup)).path).toBeNull()
    expect(ambiguous.asked).toContain('name:index.ts')
  })

  test('a miss is answered with a null path', async () => {
    const { lookup } = disk({})
    expect(await resolveLink('nope.ts', roots, lookup)).toEqual({
      text: 'nope.ts',
      path: null,
      lines: null,
      folder: false,
    })
  })
})

describe('Lru', () => {
  test('forgets the least recently used past the limit', () => {
    const cache = new Lru<number>(2)
    cache.set('a', 1)
    cache.set('b', 2)
    cache.get('a')
    cache.set('c', 3)
    expect(cache.get('b')).toBeUndefined()
    expect(cache.get('a')).toBe(1)
    expect(cache.size).toBe(2)
  })

  test('drops a path and everything under it, not its neighbours', () => {
    const cache = new Lru<string>(10)
    for (const key of ['/w/src', '/w/src/a.ts', '/w/srcx/a.ts']) cache.set(key, 'none')
    cache.dropUnder('/w/src')
    expect(cache.get('/w/src')).toBeUndefined()
    expect(cache.get('/w/src/a.ts')).toBeUndefined()
    expect(cache.get('/w/srcx/a.ts')).toBe('none')
  })
})
