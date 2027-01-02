/**
 * The pointer over the small window that has no keys (`host/platform/tauri-hand.ts`): a part of the page is told that it came and went as the
 * browser would tell it, and the button under it is marked for as long as it is there.
 */
import { afterAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'

import { Hand } from '../src/host/platform/tauri-hand.ts'

const page = new Window()
const before = globalThis.PointerEvent
Object.assign(globalThis, { PointerEvent: page.PointerEvent })
afterAll(async () => {
  Object.assign(globalThis, { PointerEvent: before })
  await page.happyDOM.close()
})

const named = (of: EventTarget | null) => (of as Element | null)?.tagName ?? 'none'

function room() {
  const { document } = page
  document.body.innerHTML = '<nav><button id="one"><i></i></button><button id="two"></button></nav>'
  const find = (selector: string) => document.querySelector(selector) as unknown as Element
  const [nav, one, mark, two] = [find('nav'), find('#one'), find('i'), find('#two')]
  // What is drawn where is not known here: each has a column of its own.
  document.elementFromPoint = ((x: number) => [null, nav, mark, two][x] ?? null) as never
  const heard: string[] = []
  for (const type of ['pointerover', 'pointerout'])
    nav.addEventListener(type, (event) => {
      const { target, relatedTarget } = event as PointerEvent
      heard.push(`${type} ${named(target)} ${named(relatedTarget)}`)
    })
  return { hand: new Hand(document as never), heard, one, two }
}

test('it comes to a part, goes to the next and leaves, as a browser tells it', () => {
  const { hand, heard, one, two } = room()
  hand.moves({ x: 2, y: 0 })
  expect([one.hasAttribute('data-over'), heard.splice(0)]).toEqual([true, ['pointerover I none']])
  hand.moves({ x: 2, y: 1 })
  expect(heard.splice(0)).toEqual([])
  hand.moves({ x: 3, y: 0 })
  expect(heard.splice(0)).toEqual(['pointerout I BUTTON', 'pointerover BUTTON I'])
  expect([one.hasAttribute('data-over'), two.hasAttribute('data-over')]).toEqual([false, true])
  hand.moves(null)
  expect(heard.splice(0)).toEqual(['pointerout BUTTON none'])
  expect(two.hasAttribute('data-over')).toBe(false)
})

test('a part that is drawn no more is left by what it was in, which is there still', () => {
  const { hand, heard, one } = room()
  hand.moves({ x: 2, y: 0 })
  one.remove()
  heard.length = 0
  hand.moves({ x: 3, y: 0 })
  expect(heard.splice(0)).toEqual(['pointerout NAV BUTTON', 'pointerover BUTTON NAV'])
  hand.moves({ x: 3, y: 1 })
  page.document.querySelector('#two')?.remove()
  hand.moves(null)
  expect(heard).toEqual(['pointerout NAV none'])
})
