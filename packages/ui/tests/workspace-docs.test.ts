/**
 * A work session's documents: opening, closing and bringing forward keep one document a key and
 * a front that is open; a terminal that is gone takes its tab with it; what was kept reads back
 * with anything unreadable left out.
 */
import { expect, test } from 'bun:test'

import type { Doc } from '../src/workspace/docs.ts'
import {
  closed,
  docKey,
  fronted,
  frontOf,
  NO_DOCS,
  opened,
  pathOf,
  renamed,
  reopened,
  sessionsOf,
  terminalOf,
  withTerminals,
} from '../src/workspace/docs.ts'

const file: Doc = { kind: 'file', path: 'src/cart.ts' }
const diff: Doc = { kind: 'diff', path: 'src/cart.ts' }
const shell: Doc = { kind: 'terminal', id: 't1' }

test('a file and its diff are two documents, each with one key', () => {
  expect(docKey(file)).not.toBe(docKey(diff))
  expect(pathOf(diff)).toBe('src/cart.ts')
  expect(terminalOf(shell)).toBe('t1')
  expect(pathOf(shell)).toBeNull()
})

test('opening an open document brings it forward without a second tab', () => {
  const twice = opened(opened(opened(NO_DOCS, file), shell), file)
  expect(twice.docs).toEqual([file, shell])
  expect(frontOf(twice)).toEqual(file)
})

test('closing the front document brings the last one left forward', () => {
  const three = opened(opened(opened(NO_DOCS, file), diff), shell)
  expect(frontOf(closed(three, docKey(shell)))).toEqual(diff)
  const none = closed(closed(closed(three, docKey(shell)), docKey(diff)), docKey(file))
  expect([none.docs, none.front]).toEqual([[], null])
  // Closing one behind keeps the front where it is.
  expect(frontOf(closed(three, docKey(file)))).toEqual(shell)
})

test('a closed tab opens again in front, the last closed first; a terminal does not', () => {
  const three = opened(opened(opened(NO_DOCS, file), diff), shell)
  const gone = closed(closed(closed(three, docKey(file)), docKey(diff)), docKey(shell))
  expect(gone.docs).toEqual([])
  expect(gone.closed).toEqual([file, diff])
  const back = reopened(gone)
  expect(back.docs).toEqual([diff])
  expect(frontOf(back)).toEqual(diff)
  expect(reopened(back).docs).toEqual([diff, file])
  expect(reopened(reopened(back))).toEqual(reopened(back))
  expect(reopened(NO_DOCS)).toBe(NO_DOCS)
})

test('closing the same tab twice keeps it once, at the end', () => {
  const twice = closed(
    opened(closed(opened(opened(NO_DOCS, file), diff), docKey(file)), file),
    docKey(file),
  )
  expect(twice.closed).toEqual([file])
})

test('only an open document can be brought forward', () => {
  const one = opened(NO_DOCS, file)
  expect(fronted(one, docKey(shell))).toBe(one)
})

test('a terminal that is gone closes its tab; the files stay', () => {
  const both = opened(opened(NO_DOCS, file), shell)
  expect(withTerminals(both, new Set(['t1']))).toEqual(both)
  expect(withTerminals(both, new Set())).toEqual({ docs: [file], front: docKey(file) })
})

test('what was kept reads back, anything else is left out', () => {
  const kept = {
    a: {
      docs: [file, { kind: 'canvas' }, { kind: 'file', path: '' }, shell],
      front: docKey(shell),
    },
    b: { docs: [file], front: 'f:not-open' },
    c: 'not documents',
  }
  expect(sessionsOf(kept)).toEqual({
    a: { docs: [file, shell], front: docKey(shell) },
    // The one in front did not read back: the last one left comes forward, as when it is closed.
    b: { docs: [file], front: docKey(file) },
  })
  expect(sessionsOf(null)).toEqual({})
  expect(sessionsOf([1, 2])).toEqual({})
})

test('an entry renamed takes its documents along, and those of the files under a folder', () => {
  let docs = opened(NO_DOCS, { kind: 'file', path: 'src/a.ts' })
  docs = opened(docs, { kind: 'diff', path: 'src/b.ts' })
  docs = opened(docs, { kind: 'file', path: 'srcs/c.ts' })
  docs = fronted(docs, 'f:src/a.ts')
  const moved = renamed(docs, 'src', 'lib')
  expect(moved.docs.map(pathOf)).toEqual(['lib/a.ts', 'lib/b.ts', 'srcs/c.ts'])
  expect(moved.front).toBe('f:lib/a.ts')
  expect(renamed(moved, 'lib/a.ts', 'lib/z.ts').docs.map(pathOf)).toEqual([
    'lib/z.ts',
    'lib/b.ts',
    'srcs/c.ts',
  ])
})

test('a Settings tab kept from before Settings was the window’s own screen is not read back', () => {
  // Settings stands over the window now (`settings-screen.tsx`): no document is a page.
  const kept = { s1: { docs: [{ kind: 'page', page: 'usage' }, file], front: null } }
  expect(sessionsOf(kept)['s1']?.docs).toEqual([file])
})

test('a compare or an image in front goes with the visit, and the last tab left comes forward', () => {
  const compare: Doc = { kind: 'compare', id: 'c1', title: 'Changes' }
  const image: Doc = { kind: 'image', id: 'i1', title: 'shot.png' }
  for (const passing of [compare, image]) {
    const kept = opened(opened(opened(NO_DOCS, file), diff), passing)
    const back = sessionsOf(JSON.parse(JSON.stringify({ s1: kept })))['s1']
    expect(back).toEqual({ docs: [file, diff], front: docKey(diff) })
  }
  const alone = opened(NO_DOCS, compare)
  expect(sessionsOf({ s1: alone })['s1']).toEqual(NO_DOCS)
})
