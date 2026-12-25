/**
 * The search's matcher and its list, as a person typing would find things.
 */
import { describe, expect, test } from 'bun:test'
import { assert, property, string } from 'fast-check'

import type { Findable } from '../src/search.ts'
import { counted, laidOut, match, rank } from '../src/search.ts'

/** A match the test expects to be found. */
function found(typed: string, text: string) {
  const hit = match(typed, text)
  if (hit === null) throw new Error(`expected "${typed}" in "${text}"`)
  return hit
}

describe('match', () => {
  test('nothing typed matches everything, marking nothing', () => {
    expect(match('  ', 'New Terminal')).toEqual({ score: 0, ranges: [] })
  })

  test('a word found whole is marked where it stands, in any case', () => {
    expect(found('term', 'New Terminal').ranges).toEqual([[4, 8]])
  })

  test('every word must be found, each marked', () => {
    expect(found('new term', 'New Terminal').ranges).toEqual([
      [0, 3],
      [4, 8],
    ])
    expect(match('new board', 'New Terminal')).toBeNull()
  })

  test('scattered letters in order still match, marked one run each', () => {
    expect(match('nwt', 'New Work Session')).toBeNull()
    expect(found('nws', 'New Work Session').ranges).toEqual([
      [0, 1],
      [4, 5],
      [9, 10],
    ])
  })

  test('letters out of order do not match', () => {
    expect(match('tn', 'Note')).toBeNull()
  })

  test('the start of the text beats a word inside it, which beats the middle of a word', () => {
    const start = found('board', 'Board').score
    const word = found('board', 'Open Board').score
    const inside = found('oard', 'Board').score
    expect(start).toBeGreaterThan(word)
    expect(word).toBeGreaterThan(inside)
  })

  test('a word found whole beats the same letters scattered', () => {
    expect(found('set', 'Settings').score).toBeGreaterThan(found('set', 'Split View to Edit').score)
  })

  test('a capital inside a word starts a word of its own', () => {
    expect(found('ts', 'checkoutTs').ranges).toEqual([[8, 10]])
  })

  test('a path finds by its name and by its folders', () => {
    expect(found('cart', 'src/cart.ts').ranges).toEqual([[4, 8]])
    expect(found('sc', 'src/cart.ts').ranges).toEqual([
      [0, 1],
      [4, 5],
    ])
  })

  test('the marked letters are the typed ones, in order, inside the text', () => {
    assert(
      property(string({ maxLength: 12 }), string({ maxLength: 24 }), (typed, text) => {
        const hit = match(typed, text)
        if (hit === null) return
        const marked = hit.ranges.map(([from, to]) => text.slice(from, to)).join('')
        let at = 0
        for (const letter of marked.toLowerCase()) {
          at = typed.toLowerCase().indexOf(letter, at)
          expect(at).toBeGreaterThanOrEqual(0)
        }
        for (const [from, to] of hit.ranges) {
          expect(from).toBeLessThan(to)
          expect(to).toBeLessThanOrEqual(text.length)
        }
      }),
    )
  })
})

const SCOPES = ['Sessions', 'Files'] as const
type Scope = (typeof SCOPES)[number]
const entry = (scope: Scope, title: string, detail = ''): Findable<Scope> => ({
  id: `${scope} ${title}`,
  scope,
  title,
  detail,
})

describe('rank', () => {
  const all = [
    entry('Sessions', 'Fix the cart'),
    entry('Files', 'cart.ts', 'src'),
    entry('Sessions', 'Review'),
    entry('Files', 'README.md', 'docs/shop'),
  ]

  test('best first; a tie keeps the list order', () => {
    expect(rank(all, 'cart').map((one) => one.title)).toEqual(['cart.ts', 'Fix the cart'])
  })

  test('a file answers to its path as it is typed, whole or from the middle', () => {
    const files = [entry('Files', 'app.ts', 'packages/web/src'), entry('Files', 'app.ts', 'docs')]
    for (const typed of ['packages/web/src/app.ts', 'src/app.ts', 'src/app'])
      expect(rank(files, typed).map((hit) => hit.detail)).toEqual(['packages/web/src'])
  })

  test('the detail answers only with whole words, marking nothing', () => {
    const shop = rank(all, 'shop')
    expect(shop.map((one) => [one.title, one.ranges])).toEqual([['README.md', []]])
  })

  test('counts each scope and all', () => {
    expect(counted(rank(all, 'r'), SCOPES)).toEqual({ All: 4, Sessions: 2, Files: 2 })
  })
})

const titles = (laid: ReturnType<typeof laidOut>) =>
  laid.map((section) => [section.title, section.entries.length])

describe('found, laid out', () => {
  const all = [1, 2, 3, 4, 5, 6].map((n) => entry('Sessions', `Session ${n}`))

  test('the best on its own, then the rest by scope, a few of each, never an empty section', () => {
    const hits = rank([...all, entry('Files', 'session.ts')], 'session')
    expect(titles(laidOut(hits, 'All', SCOPES))).toEqual([
      ['Top Hit', 1],
      ['Sessions', 4],
      ['Files', 1],
    ])
  })

  test('a scope lists more of its own alone', () => {
    expect(titles(laidOut(rank(all, 'session'), 'Sessions', SCOPES))).toEqual([['Sessions', 6]])
  })

  test('nothing found is no section at all', () => {
    expect(laidOut([], 'All', SCOPES)).toEqual([])
  })
})

test('a letter whose small form is longer shifts no range after it, and is found by its plain one', () => {
  expect(match('cart', 'İstanbul cart')?.ranges).toEqual([[9, 13]])
  expect(match('istanbul', 'İstanbul cart')?.ranges).toEqual([[0, 8]])
})
