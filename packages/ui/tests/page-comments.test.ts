/**
 * The comments on a page as the message's draft holds them: one to an element, numbered in the
 * order they were made, changed in their own place, and shown only on the page they are of.
 */
import { expect, test } from 'bun:test'

import { commentNumber } from '../src/composer/draft-parts.ts'
import type { Draft } from '../src/host.tsx'
import { EMPTY_DRAFT } from '../src/host.tsx'
import { commentRef } from '../src/web/page-comments.ts'
import type { Comment } from '../src/web/page-comments.ts'
import {
  commentAt,
  commentsOn,
  marksOf,
  withComment,
  withoutComment,
} from '../src/web/page-comments.ts'
import type { PickedElement } from '../src/web/web-pages.ts'

const URL = 'http://localhost:3000/cart'
const picked = (selector: string | null, url = URL): PickedElement => ({
  element: {
    role: 'button',
    name: 'Pay',
    selector,
    text: 'Pay',
    html: '<button>Pay</button>',
    box: { x: 0, y: 0, width: 10, height: 10 },
    viewport: { width: 360, height: 700 },
  },
  url,
  title: 'Cart',
  epoch: 'e1',
})
const comment = (id: string, note: string, on = picked(`#${id}`), page = 'p1'): Comment =>
  commentRef(on, note, { page, id }).ref

const text: Draft = { text: 'Look at these', parts: [] }
const two = withComment(withComment(text, comment('a', 'bigger')), comment('b', 'blue'))

test('a page has its own comments in the order they were made, another page none of them', () => {
  expect(commentsOn(two, 'p1').map(({ note }) => note)).toEqual(['bigger', 'blue'])
  expect(commentsOn(two, 'p2')).toEqual([])
})

test('a comment is numbered on its own page, a tab of Chrome apart from any other', () => {
  const inTab = (id: string, tab: number): Comment => {
    const made = comment(id, id)
    return { ...made, page: { ...made.page, target: { kind: 'chrome', tab } } }
  }
  const all = [comment('a', 'a'), inTab('b', 1), inTab('c', 2), inTab('d', 1)]
  const { parts } = all.reduce(withComment, text)
  expect(parts.map((_, index) => commentNumber(parts, index))).toEqual([1, 1, 1, 2])
  expect(commentsOn({ ...text, parts }, 'p1').map(({ note }) => note)).toEqual(['a'])
})

test('an element pressed again is its comment; one without a selector is always a new one', () => {
  const all = commentsOn(two, 'p1')
  expect(commentAt(all, picked('#a'))?.note).toBe('bigger')
  expect(commentAt(all, picked('#a', `${URL}#top`))?.note).toBe('bigger')
  expect(commentAt(all, picked('#a', 'http://localhost:3000/'))).toBeNull()
  expect(commentAt([comment('c', 'x', picked(null))], picked(null))).toBeNull()
})

test('a comment changed keeps its number, and the words typed in the message stay', () => {
  const now = withComment(two, comment('a', 'smaller'))
  expect(commentsOn(now, 'p1').map(({ note }) => note)).toEqual(['smaller', 'blue'])
  expect(now.text).toBe('Look at these')
})

test('one taken away leaves the rest, numbered anew', () => {
  const now = withoutComment(two, 'p1', 'a')
  expect(marksOf(commentsOn(now, 'p1'), URL, null)).toEqual({
    marks: [{ n: 1, selector: '#b' }],
    on: null,
  })
})

test('another address of the same tab shows none of them, and what is written about is outlined', () => {
  const all = commentsOn(two, 'p1')
  expect(marksOf(all, 'http://localhost:3000/', null).marks).toEqual([])
  expect(marksOf(all, `${URL}#pay`, picked('#new'))).toEqual({
    marks: [
      { n: 1, selector: '#a' },
      { n: 2, selector: '#b' },
    ],
    on: '#new',
  })
  expect(commentsOn(EMPTY_DRAFT, 'p1')).toEqual([])
})
