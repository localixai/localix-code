/**
 * Find in the chat: the query matched in the words a person reads, case ignored unless asked, as
 * words and never as a pattern; every match lit and the one shown walked forward and back, round;
 * the count kept, and the match shown, as the conversation grows.
 */
import { afterAll, expect, test } from 'bun:test'

import type { Lights } from '../src/session/chat-find.ts'
import { ChatFind } from '../src/session/chat-find.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => {
  await page.happyDOM.close()
})

/** A chat holding `html`, and the lights as the page would set them. */
function chat(html: string) {
  page.document.body.innerHTML = `<div id="log">${html}</div>`
  const root = page.document.getElementById('log') as unknown as Element
  const lit = new Map<string, readonly Range[]>()
  const shown: Range[] = []
  const lights: Lights = {
    set: (name, ranges) => void lit.set(name, ranges),
    clear: (name) => void lit.delete(name),
  }
  const find = new ChatFind(
    () => root,
    lights,
    (range) => void shown.push(range),
  )
  return { root, lit, shown, find }
}

const words = (ranges: readonly Range[] | undefined) =>
  (ranges ?? []).map((range) => range.toString())
const query = (text: string, matchCase = false) => ({ text, matchCase })

test('every match is lit, its case ignored, the query taken as words and never as a pattern', () => {
  const { lit, find } = chat('<p>Free delivery from $30.</p><p>FREE returns, a.c and abc</p>')
  expect(find.step(query('free'))).toEqual({ at: 0, of: 2 })
  expect(words(lit.get('lx-find'))).toEqual(['Free', 'FREE'])
  expect(words(lit.get('lx-find-shown'))).toEqual(['Free'])
  expect(find.step(query('a.c'))).toEqual({ at: 0, of: 1 })
  expect(find.step(query('FREE', true))).toEqual({ at: 0, of: 1 })
})

test('next and previous walk the matches round, each brought into view', () => {
  const { shown, find } = chat('<p>cart one</p><p>cart <b>two</b></p><p>cart three</p>')
  find.step(query('cart'))
  expect(find.step(null)).toEqual({ at: 1, of: 3 })
  expect(find.step(null, true)).toEqual({ at: 0, of: 3 })
  expect(find.step(null, true)).toEqual({ at: 2, of: 3 })
  expect(shown).toHaveLength(4)
})

test('a match runs across the parts of a line; a field and what is hidden are not read', () => {
  const { find } = chat('<p>an <b>ar</b>row</p><textarea>arrow</textarea><p hidden>arrow</p>')
  expect(find.step(query('arrow'))).toEqual({ at: 0, of: 1 })
})

test('the chat grows: the count follows and the match shown stays; closed, nothing is lit', () => {
  const { root, lit, find } = chat('<p>one go</p><p>two go</p>')
  find.step(query('go'))
  find.step(null)
  root.insertAdjacentHTML('beforeend', '<p>three go</p>')
  expect(find.again()).toEqual({ at: 1, of: 3 })
  find.clear()
  expect(lit.size).toBe(0)
})

test('a letter whose small form is longer shifts no match after it', () => {
  const { lit, find } = chat('<p>İstanbul İzmir: the Cart, and a cart</p>')
  expect(find.step(query('cart'))).toEqual({ at: 0, of: 2 })
  expect(words(lit.get('lx-find'))).toEqual(['Cart', 'cart'])
  expect(find.step(query('İzmir'))).toEqual({ at: 0, of: 1 })
  expect(words(lit.get('lx-find'))).toEqual(['İzmir'])
})
