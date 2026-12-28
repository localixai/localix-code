/**
 * A tap on a field where the keyboard is laid over the page: the field takes the focus with no
 * scroll before the browser gives it one, so the page does not slide up under the keyboard.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { Window } from 'happy-dom'

import { focusOnTap, TAP_MS } from '../src/host/platform/keyboard-tap.ts'

let page: Window
let asked: (string | boolean | undefined)[]
let stop: () => void

beforeEach(() => {
  page = new Window()
  asked = []
  page.document.body.innerHTML = `
    <input id="name"><input id="tick" type="checkbox"><input id="fixed" readonly>
    <div id="words" contenteditable="true"><p id="line">hello</p><button id="chip">x</button></div>
    <button id="send">Send</button>`
  for (const node of page.document.querySelectorAll('input, [contenteditable], button'))
    Object.defineProperty(node, 'focus', {
      value: (options?: { preventScroll?: boolean }) => asked.push(node.id, options?.preventScroll),
    })
  stop = focusOnTap(page.document as unknown as Document)
})

afterEach(() => {
  stop()
  page.close()
})

/** A finger put on `id` at 100,100 and lifted `moved` px lower, `held` ms later. */
function tap(id: string, moved = 0, held = 50): void {
  const fire = (kind: string, y: number, at: number): void => {
    const event = new page.Event(kind, { bubbles: true, cancelable: true })
    const spot = [{ clientX: 100, clientY: y }]
    Object.defineProperties(event, {
      touches: { value: kind === 'touchstart' ? spot : [] },
      changedTouches: { value: spot },
      timeStamp: { value: at },
    })
    page.document.getElementById(id)?.dispatchEvent(event)
  }
  fire('touchstart', 100, 0)
  fire('touchend', 100 + moved, held)
}

test('a field, or the words in one, takes the focus with no scroll', () => {
  tap('name')
  tap('line')
  expect(asked).toEqual(['name', true, 'words', true])
})

test('what brings up no keyboard is left to the browser', () => {
  for (const id of ['tick', 'fixed', 'chip', 'send']) tap(id)
  expect(asked).toEqual([])
})

test('a scroll that starts on a field and a finger held on it are no tap', () => {
  tap('name', 40)
  tap('name', 0, TAP_MS + 1)
  expect(asked).toEqual([])
})
