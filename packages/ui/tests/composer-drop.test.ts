/**
 * What a drop brings: the editor's URI list, a plain URI list, `resourceurls`, `codeeditors` and
 * system files, alone or mixed; each path once; folders by their trailing slash; system files that
 * are not images counted only when no URI came; and whether a drag is usable at all.
 */
import { expect, test } from 'bun:test'

import type { DropSource } from '../src/composer/drop-data.ts'
import { readDrop, usableDrag } from '../src/composer/drop-data.ts'

const source = (data: Readonly<Record<string, string>>, files: DropSource['files'] = []) => ({
  types: [...Object.keys(data), ...(files.length > 0 ? ['Files'] : [])],
  getData: (type: string) => data[type] ?? '',
  files,
})

const paths = (read: ReturnType<typeof readDrop>) =>
  read.parts.map((part) =>
    'ref' in part ? `${part.ref.kind}:${'path' in part.ref ? part.ref.path : ''}` : part.kind,
  )

test('the editor list and a plain list: files, folders by a trailing slash, comments skipped', () => {
  const read = readDrop(
    source({
      'application/vnd.code.uri-list': 'file:///w/src/a.ts\r\nfile:///w/docs/\n',
      'text/uri-list':
        '# a comment\nfile:///w/src/a.ts\nfile:///w/My%20File.md\nhttps://x.dev/page',
    }),
  )
  expect(paths(read)).toEqual(['file:/w/src/a.ts', 'folder:/w/docs', 'file:/w/My File.md'])
  expect(read.others).toEqual([])
})

test('resourceurls and codeeditors, as strings or serialised URIs', () => {
  const read = readDrop(
    source({
      ResourceURLs: JSON.stringify(['file:///w/a.ts', { scheme: 'file', path: '/w/b.ts' }]),
      CodeEditors: JSON.stringify([
        { resource: { external: 'file:///w/c.ts' } },
        { resource: 'file:///w/a.ts' },
      ]),
    }),
  )
  expect(paths(read)).toEqual(['file:/w/a.ts', 'file:/w/b.ts', 'file:/w/c.ts'])
})

test('bad JSON and other schemes carry nothing', () => {
  const read = readDrop(
    source({
      resourceurls: '{nope',
      codeeditors: '[1, null, {}]',
      'text/uri-list': 'untitled:Untitled-1',
    }),
  )
  expect(read.parts).toEqual([])
})

test('system files: images read here, the rest sent as bytes, only when no URI came', () => {
  const files = [
    { type: 'image/png', name: 'shot.png' },
    { type: 'application/pdf', name: 'spec.pdf' },
  ]
  const alone = readDrop(source({}, files))
  expect([alone.images, alone.others]).toEqual([[0], [1]])
  // A drag from the editor lists its files under `Files` too: the URIs are the files.
  const withUris = readDrop(source({ 'text/uri-list': 'file:///w/shot.png' }, files))
  expect([paths(withUris), withUris.images, withUris.others]).toEqual([
    ['file:/w/shot.png'],
    [],
    [],
  ])
})

test('a drag is usable when it carries one of the types the composer reads', () => {
  expect(usableDrag(['text/uri-list'])).toBe(true)
  expect(usableDrag(['Files'])).toBe(true)
  expect(usableDrag(['ResourceURLs'])).toBe(true)
  expect(usableDrag(['text/plain'])).toBe(false)
  expect(usableDrag([])).toBe(false)
})
