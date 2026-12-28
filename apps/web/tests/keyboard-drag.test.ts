/**
 * A finger dragged with a keyboard laid over the page: it scrolls what scrolls under it, and never
 * pulls the page itself up from over the keyboard.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { Window } from 'happy-dom'

import { holdPage } from '../src/host/platform/keyboard-drag.ts'

let page: Window
let stop: () => void

beforeEach(() => {
  page = new Window()
  page.document.documentElement.toggleAttribute('data-keyboard', true)
  page.document.body.innerHTML = `
    <div id="chat" style="overflow-y: auto"><p id="words">hello</p></div><div id="composer"></div>`
  size('chat', 1000, 300, 200)
  stop = holdPage(page.document as unknown as Document)
})

afterEach(() => {
  stop()
  page.close()
})

/** Gives `id` a content's height, its own, and how far down it is scrolled. */
function size(id: string, content: number, own: number, top: number): void {
  const node = page.document.getElementById(id)
  Object.defineProperties(node, {
    scrollHeight: { value: content, configurable: true },
    clientHeight: { value: own, configurable: true },
    scrollTop: { value: top, configurable: true },
  })
}

/** Whether the page is held as a finger on `id` moves by each of `moves`, one after another. */
function drag(id: string, moves: readonly (readonly [number, number])[], after = 20): boolean[] {
  const node = page.document.getElementById(id)
  const fire = (kind: string, x: number, y: number, at: number): boolean => {
    const event = new page.Event(kind, { bubbles: true, cancelable: true })
    Object.defineProperties(event, {
      touches: { value: [{ clientX: x, clientY: y }] },
      timeStamp: { value: at },
    })
    node?.dispatchEvent(event)
    return event.defaultPrevented
  }
  fire('touchstart', 100, 300, 0)
  return moves.map(([x, y], step) => fire('touchmove', 100 + x, 300 + y, after + step))
}

test('over what does not scroll the page is held, all the way', () => {
  expect(
    drag('composer', [
      [0, -5],
      [0, -90],
    ]),
  ).toEqual([true, true])
  expect(drag('composer', [[0, 5]])).toEqual([true])
})

test('what scrolls goes on scrolling, while it has more that way', () => {
  expect(
    drag('words', [
      [0, -5],
      [0, -90],
    ]),
  ).toEqual([false, false])
  size('chat', 1000, 300, 700)
  expect(drag('words', [[0, -5]])).toEqual([true])
  expect(drag('words', [[0, 5]])).toEqual([false])
})

test('a drag sideways, a finger held first and a page with no keyboard are left alone', () => {
  expect(
    drag('composer', [
      [9, 2],
      [40, -30],
    ]),
  ).toEqual([false, false])
  expect(drag('composer', [[0, -5]], 900)).toEqual([false])
  page.document.documentElement.toggleAttribute('data-keyboard', false)
  expect(drag('composer', [[0, -5]])).toEqual([false])
})
