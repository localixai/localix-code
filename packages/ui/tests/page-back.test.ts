/**
 * A phone's page goes back under a swipe to the right (`lib/page-back.ts`): how far it follows the
 * finger, whether a let-go goes back, and which part of the page moves for what Back uncovers.
 */
import { describe, expect, test } from 'bun:test'
import { Window } from 'happy-dom'

import { FLICK } from '../src/lib/fling.ts'
import { PAGE_GIVE, pageGoesBack, pageParts, pageShift } from '../src/lib/page-back.ts'

describe('how far the page follows the finger', () => {
  test('one to one over the chat or the list, never left of its place or past the screen', () => {
    expect(pageShift(120, 400, 'chat')).toBe(120)
    expect(pageShift(-30, 400, 'list')).toBe(0)
    expect(pageShift(900, 400, 'chat')).toBe(400)
  })
  test('a section’s own page, with nothing drawn under it, gives way a quarter', () => {
    expect(pageShift(200, 400, 'page')).toBe(200 * PAGE_GIVE)
  })
})

describe('whether a let-go goes back', () => {
  test('past half the screen it goes back; short of it, the page returns', () => {
    expect(pageGoesBack(260, 0, 400)).toBe(true)
    expect(pageGoesBack(120, 0, 400)).toBe(false)
  })
  test('a flick to the right goes back from anywhere; one to the left keeps the page', () => {
    expect(pageGoesBack(40, FLICK + 0.1, 400)).toBe(true)
    expect(pageGoesBack(300, -(FLICK + 0.1), 400)).toBe(false)
  })
})

const page = (open: boolean) => {
  const { document } = new Window()
  document.body.innerHTML = `<div class="lx-window" data-phone><div class="lx-work-row">
    <div class="lx-layer-main"><div class="lx-settings"${open ? ' data-open' : ''}>
      <nav class="lx-settings-nav"></nav><section class="lx-settings-page"></section>
    </div></div></div></div>`
  return document as unknown as Document
}

describe('what moves', () => {
  test('back to the chat, the whole page moves and nothing is uncovered inside it', () => {
    const parts = pageParts(page(true), 'chat')
    expect(parts?.moving.className).toBe('lx-layer-main')
    expect(parts?.peek).toBeNull()
  })
  test('back to the list, the section moves and the list shows under it', () => {
    const parts = pageParts(page(true), 'list')
    expect(parts?.moving.className).toBe('lx-settings-page')
    expect(parts?.peek?.className).toBe('lx-settings')
  })
  test('a section’s own page moves the section, with the list kept out of sight', () => {
    expect(pageParts(page(true), 'page')?.peek).toBeNull()
  })
  test('no page over the chat, nothing moves', () => {
    const { document } = new Window()
    expect(pageParts(document as unknown as Document, 'chat')).toBeNull()
  })
})
