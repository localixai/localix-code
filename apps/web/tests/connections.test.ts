/**
 * A link that carries a daemon (`#port=…&token=…&folder=…`, as `localixd` prints one) becomes a
 * kept connection once, and leaves the address bar without the token.
 */
import { expect, test } from 'bun:test'

import type { Shelf } from '@localix-code/runtime'

import { takeFragment, webConnections } from '../src/connections.ts'

function shelf(): Shelf {
  const kept = new Map<string, string>()
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  }
}

function visit(on: Shelf, hash: string) {
  const urls: string[] = []
  const got = takeFragment(
    on,
    { hash, pathname: '/code', search: '?a=1' },
    { replaceState: (_d, _u, url) => void urls.push(String(url)) },
  )
  return { got, urls }
}

const TOKEN = 'a'.repeat(43)

test('a link with a daemon is kept, made current, and the token leaves the address', () => {
  const on = shelf()
  const { got, urls } = visit(on, `#port=7787&token=${TOKEN}&folder=/w/shop`)
  expect(got?.port).toBe(7787)
  expect(got?.folder).toBe('/w/shop')
  expect(urls).toEqual(['/code?a=1'])
  const { current, all } = webConnections(on).read()
  expect(all).toHaveLength(1)
  expect(current?.id).toBe(got?.id)
})

test('the same daemon again is the one kept, with the folder the link names', () => {
  const on = shelf()
  const first = visit(on, `#port=7787&token=${TOKEN}&folder=/w/shop`).got
  const again = visit(on, `#port=7787&token=${TOKEN}&folder=/w/blog`).got
  expect(again?.id).toBe(first?.id)
  expect(again?.folder).toBe('/w/blog')
  expect(
    webConnections(on)
      .read()
      .all.map((each) => each.folder),
  ).toEqual(['/w/blog'])
})

test('an address without a daemon changes nothing', () => {
  const on = shelf()
  expect(visit(on, '').got).toBeNull()
  expect(visit(on, '#port=7787').urls).toEqual([])
  expect(visit(on, `#port=nope&token=${TOKEN}`).got).toBeNull()
  expect(webConnections(on).read().all).toEqual([])
})
