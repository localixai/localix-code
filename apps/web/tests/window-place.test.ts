/**
 * Each window of the page keeps its own tabs: the first under the keys it always had, another
 * under its name from its address; a tab torn out of another window comes in the address with
 * its work session, opens in front there, and the route follows it.
 */
import { expect, test } from 'bun:test'

import type { Carry, WorkDocs } from '@localix-code/ui'
import { createDocsStore } from '@localix-code/ui'

import {
  carriedOf,
  carryPart,
  keyed,
  openCarried,
  routeOf,
  windowOf,
} from '../src/host/window-place.ts'

test('the first window has no name; another is named by its address', () => {
  expect(windowOf('')).toBeNull()
  expect(windowOf('?window=w2')).toBe('w2')
  expect(windowOf('?window=../x')).toBeNull()
  expect(keyed('lx.docs./w/shop', null)).toBe('lx.docs./w/shop')
  expect(keyed('lx.docs./w/shop', 'w2')).toBe('lx.docs./w/shop@w2')
})

test('a torn-out tab is carried in the address and read back', () => {
  const carry: Carry = { doc: { kind: 'file', path: 'src/a b.ts' }, session: 's-1' }
  expect(carriedOf(`?window=w2&${carryPart(carry)}`)).toEqual(carry)
  expect(carryPart(null)).toBe('')
  expect(carriedOf('?window=w2')).toBeNull()
})

test('the carried tab opens in front of its session, and the route goes to that chat', () => {
  const kept = new Map<string, string>()
  const keeping = { getItem: (key: string) => kept.get(key) ?? null, setItem: kept.set.bind(kept) }
  const docs = createDocsStore(keeping, 'k', () => undefined)
  const carry: Carry = { doc: { kind: 'board' }, session: 's-1' }
  openCarried(docs, carry)
  const now: WorkDocs = docs.get('s-1')
  expect(now.docs).toEqual([{ kind: 'board' }])
  expect(now.front).toBe('b:board')
  const toChat: unknown = routeOf(carry)
  const toNew: unknown = routeOf({ ...carry, session: 'new' })
  expect(toChat).toEqual({ kind: 'session', session: 's-1' })
  expect(toNew).toEqual({ kind: 'home' })
  expect(routeOf(null)).toBeNull()
})
