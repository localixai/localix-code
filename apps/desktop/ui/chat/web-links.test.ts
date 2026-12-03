//! A web link in the chat, clicked: its address goes to the window, which opens it where the
//! person's Open links setting says (or asks), since the chat's page itself may go nowhere. Any
//! other link (a path the chat opens itself, an anchor, a mail address) is left to the page.
import { afterEach, expect, test } from 'bun:test'
import { open, one } from '../test-page'
import { followWebLinks } from './web-links'

const closing: (() => Promise<void>)[] = []
afterEach(async () => {
  await Promise.all(closing.splice(0).map((close) => close()))
})

function page(html: string) {
  const { window, close } = open()
  closing.push(close)
  window.document.body.innerHTML = html
  const followed: string[] = []
  followWebLinks(window.document, (url) => followed.push(url))
  const click = (selector: string, init: MouseEventInit = {}) => {
    const event = new window.MouseEvent('click', { bubbles: true, cancelable: true, ...init })
    one(window.document, selector).dispatchEvent(event)
    return event.defaultPrevented
  }
  return { followed, click, document: window.document }
}

test('a web link is followed through the window, the page staying where it is', () => {
  const { followed, click } = page(
    '<p>See <a id="w" href="https://example.com/docs?a=1"><b id="in">the docs</b></a>.</p>',
  )
  expect(click('#in')).toBe(true)
  expect(click('#w', { metaKey: true })).toBe(true)
  expect(followed).toEqual(['https://example.com/docs?a=1', 'https://example.com/docs?a=1'])
})

test("other links are the page's own", () => {
  const { followed, click } = page(
    '<a id="mail" href="mailto:a@b.c">mail</a><a id="file" href="src/a.ts">a</a>' +
      '<a id="top" href="#top">top</a><a id="none">none</a>',
  )
  for (const id of ['#mail', '#file', '#top', '#none']) click(id)
  expect(followed).toEqual([])
})

test('a click another handler already took is left alone', () => {
  const { followed, click, document } = page('<a id="w" href="http://localhost:3000/">app</a>')
  const link = one(document, '#w')
  link.addEventListener('click', (event) => event.preventDefault())
  click('#w')
  expect(followed).toEqual([])
})
