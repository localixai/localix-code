/**
 * A drag's payload written to a `DataTransfer` and read back by the one reader: each kind under
 * its own type, the absolute paths as plain text and file URIs, the kind told from the types
 * alone, and anything that does not read taken as nothing.
 */
import { expect, test } from 'bun:test'

import { readDrop, usableDrag } from '../src/composer/drop-data.ts'
import type { DragPayload } from '../src/drag/payload.ts'
import {
  DRAG_TYPES,
  dragEnded,
  dragKind,
  dragUnderWay,
  readDrag,
  writeDrag,
} from '../src/drag/payload.ts'

function transfer() {
  const data = new Map<string, string>()
  return {
    data,
    setData: (type: string, text: string) => void data.set(type, text),
    get types() {
      return [...data.keys()]
    },
    getData: (type: string) => data.get(type) ?? '',
  }
}

const ENTRIES: DragPayload = {
  entries: [
    { root: '/home/me/app/', path: 'src/a b.ts', folder: false },
    { root: '/home/me/app/', path: 'docs', folder: true },
  ],
}

test('entries go under their type with their absolute paths as text and as file URIs', () => {
  const t = transfer()
  writeDrag(t, ENTRIES)
  expect(t.types).toEqual([DRAG_TYPES.entries, 'text/plain', 'text/uri-list'])
  expect(t.getData('text/plain')).toBe('/home/me/app/src/a b.ts\n/home/me/app/docs')
  expect(t.getData('text/uri-list')).toBe(
    'file:///home/me/app/src/a%20b.ts\r\nfile:///home/me/app/docs',
  )
  expect(readDrag(t)).toEqual(ENTRIES)
  expect(dragUnderWay()).toEqual(ENTRIES)
  dragEnded()
  expect(dragUnderWay()).toBeNull()
})

test('a tab and a session read back; the kind is told from the types alone', () => {
  for (const payload of [
    { tab: { key: 'f:src/a.ts', label: 'a.ts', path: 'src/a.ts' } },
    { session: { id: 's1', title: 'Fix the build' } },
  ] satisfies DragPayload[]) {
    const t = transfer()
    writeDrag(t, payload)
    expect(readDrag(t)).toEqual(payload)
  }
  expect(dragKind(['text/plain', 'Application/Vnd.Localix.Tab+Json'])).toBe('tab')
  expect(dragKind(['Files'])).toBeNull()
})

test('what does not read is nothing', () => {
  for (const text of [
    'nope',
    '{}',
    '{"entries":[]}',
    '{"entries":[{"root":"/r","path":"","folder":false}]}',
  ]) {
    const t = transfer()
    t.setData(DRAG_TYPES.entries, text)
    expect(readDrag(t)).toBeNull()
  }
})

test('the composer takes entries as refs, as @ does, and not tabs or sessions', () => {
  const t = transfer()
  writeDrag(t, ENTRIES)
  dragEnded()
  expect(usableDrag(t.types)).toBe(true)
  expect(readDrop({ ...t, types: t.types, files: [] }).parts).toEqual([
    { kind: 'ref', ref: { kind: 'file', path: '/home/me/app/src/a b.ts', lines: null } },
    { kind: 'ref', ref: { kind: 'folder', path: '/home/me/app/docs' } },
  ])
  const tab = transfer()
  writeDrag(tab, { tab: { key: 'k', label: 'a', path: null } })
  dragEnded()
  expect(usableDrag(tab.types)).toBe(false)
})
