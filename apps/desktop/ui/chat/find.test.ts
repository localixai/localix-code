//! Find in the chat: the query matched in the words a person reads in it, every match lit and
//! the one shown walked forward and back, the count kept as the conversation grows.
import { afterEach, expect, test } from 'bun:test'
import { open, sure } from '../test-page'
import { ChatFind, FOUND_MOST, matchesIn, type Lights } from './find'

const closing: (() => Promise<void>)[] = []
afterEach(async () => {
  await Promise.all(closing.splice(0).map((close) => close()))
})

/** A chat holding `html`, and the lights as the page would set them. */
function chat(html: string) {
  const { window, close } = open()
  closing.push(close)
  window.document.body.innerHTML = `<div id="chat">${html}</div>`
  const root = sure(window.document.getElementById('chat'), 'the chat')
  const lit = new Map<string, readonly Range[]>()
  const shown: Range[] = []
  const lights: Lights = {
    set: (name, ranges) => void lit.set(name, ranges),
    clear: (name) => void lit.delete(name),
  }
  const find = new ChatFind(() => root, lights, (range) => void shown.push(range))
  return { window, root, lit, shown, find }
}

const words = (ranges: readonly Range[] | undefined) => (ranges ?? []).map((range) => range.toString())

test('every match is lit, its case ignored, the query taken as words and never as a pattern', () => {
  const { lit, find } = chat('<p>Free delivery from $30.</p><p>FREE returns, a.c and abc</p>')
  expect(find.step('free', false, true)).toEqual({ at: 0, of: 2 })
  expect(words(lit.get('localix-code-find'))).toEqual(['Free', 'FREE'])
  expect(words(lit.get('localix-code-find-shown'))).toEqual(['Free'])
  expect(find.step('a.c', false, true)).toEqual({ at: 0, of: 1 })
  expect(find.step('$30.', false, true)).toEqual({ at: 0, of: 1 })
})

test('Next and Previous walk the matches round, and the one shown is brought into view', () => {
  const { lit, shown, find } = chat('<p>cart one</p><p>cart two</p><p>cart three</p>')
  expect(find.step('cart', false, true)).toEqual({ at: 0, of: 3 })
  expect(find.step('cart', false, false)).toEqual({ at: 1, of: 3 })
  expect(find.step('cart', false, false)).toEqual({ at: 2, of: 3 })
  expect(find.step('cart', false, false)).toEqual({ at: 0, of: 3 })
  expect(find.step('cart', true, false)).toEqual({ at: 2, of: 3 })
  expect(sure(lit.get('localix-code-find-shown')?.[0], 'the match shown').startContainer.textContent).toBe('cart three')
  expect(shown.length).toBe(5)
})

test('a match may run across the parts of one line: bold, code, a link', () => {
  const { root } = chat('<p>Run <code>bun test</code> from <b>apps</b>/desktop</p>')
  expect(words(matchesIn(root, 'run bun test from apps/desktop'))).toEqual(['Run bun test from apps/desktop'])
})

test('what a person does not read is not searched: the field typed in, what is hidden', () => {
  const { root } = chat('<p>cart</p><textarea>cart</textarea><div hidden>cart</div>'
    + '<span aria-hidden="true">cart</span><style>.cart{}</style><p>cart</p>')
  expect(matchesIn(root, 'cart').length).toBe(2)
})

test('no query, or one not there, lights nothing and says so', () => {
  const { lit, find } = chat('<p>cart</p>')
  expect(find.step('', false, true)).toEqual({ at: -1, of: 0 })
  expect(lit.size).toBe(0)
  expect(find.step('basket', false, true)).toEqual({ at: -1, of: 0 })
  expect(lit.size).toBe(0)
})

test('as many as the most are lit, never more', () => {
  const { root } = chat(`<p>${'a '.repeat(FOUND_MOST + 50)}</p>`)
  expect(matchesIn(root, 'a').length).toBe(FOUND_MOST)
})

test('as the chat grows the count follows, and the match shown stays the one it was', () => {
  const { window, root, lit, find } = chat('<p>cart one</p><p>cart two</p>')
  find.step('cart', false, true)
  find.step('cart', false, false)
  const more = window.document.createElement('p')
  more.textContent = 'cart three'
  root.prepend(more)
  expect(find.again()).toEqual({ at: 2, of: 3 })
  expect(sure(lit.get('localix-code-find-shown')?.[0], 'the match shown').startContainer.textContent).toBe('cart two')
})

test('closing takes every mark away', () => {
  const { lit, find } = chat('<p>cart</p>')
  find.step('cart', false, true)
  find.clear()
  expect(lit.size).toBe(0)
  expect(find.again()).toEqual({ at: -1, of: 0 })
})
